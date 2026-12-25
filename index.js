/**
 * dsh-usage-switch — host half.
 *
 * One sidebar seat, three vendors, chosen by the model route of the Session in
 * view. Everything stays on this side of the wire:
 *
 *   GET /usage-switch/config       gate lists only, so the widget can pick a mode
 *   GET /usage-switch/go           OpenCode GO quota   (gateway /v1/usage)
 *   GET /usage-switch/commandcode  Command Code quota  (four /alpha reads, folded)
 *   GET /usage-switch/deepseek     DeepSeek balance    (DSH account service)
 *   /quota                      all three as chat text
 *
 * The browser never sees a key: GO and Command Code keys are resolved through
 * the credentials service here, and the DeepSeek balance comes from the account
 * the harness is already signed in to.
 *
 * Config is read on every request, so Settings → Plugins edits apply without a
 * remount.
 *
 * @module dsh-usage-switch
 */

import z from '@deepseek-ai/schemastery';
import { summarizeUsage } from './lib/usage.js';
import { readOpenCodeGoConsole } from './lib/opencode-console.js';
import { summarizeCommandCode, readCommandCodeQuota } from './lib/commandcode.js';
import {
	LEGACY_COMMAND_CODE_REFS,
	commandCodeRefsFromConfig,
	keyFromCredentialRecord,
	looksLikeCommandCodeRecord,
} from './lib/credential-refs.js';
import { walletSummary } from './lib/balance.js';
import { installFetchWrapper, installStreamBinding, wireStats } from './lib/wire.js';

export const name = 'dsh-usage-switch';

/** Services this entry needs before it may run. */
export const inject = ['webServer', 'commands', 'credentials'];

const DEFAULT_GO_CREDENTIAL = 'OPENCODE_GO_API_KEY';
const DEFAULT_GO_GATEWAY = 'https://opencode.ai/zen/go';
/** Empty = follow the profile's own Command Code provider (`apiKeyEnv`), whatever the user named it. */
const DEFAULT_CC_CREDENTIAL = '';
const DEFAULT_CC_BASE = 'https://api.commandcode.ai';
const DEFAULT_CACHE_MS = 45_000;
const DEFAULT_BALANCE_CACHE_MS = 60_000;
const DEFAULT_GO_PROVIDERS = ['opencode-go'];
const DEFAULT_DEEPSEEK_PROVIDERS = ['deepseek-account', 'deepseek'];
const DEFAULT_CC_PROVIDERS = ['commandcode'];

/**
 * Adapter owned by the `opencode-go` route; its gateway base is authoritative
 * when the profile overrides it.
 */
const LLM_ENTRY = ['llm-pi-ai', '@deepseek-ai/dsh-llm-pi-ai'];
const LOCALE_ENTRY = ['locale', '@deepseek-ai/dsh-client-locale'];

/**
 * Mark one config field live-editable when this schemastery copy supports it.
 * @template T
 * @param {T} field - schema field.
 * @returns {T} the same field, volatile when available.
 */
function live(field) {
	return typeof field?.volatile === 'function' ? field.volatile() : field;
}

/** Plugin configuration, surfaced under Settings → Plugins → plugin configuration. */
export const Config = z.object({
	goCredentialRef: live(z.string().role('credential-ref').default(DEFAULT_GO_CREDENTIAL))
		.description('Credential holding the OpenCode GO API key.'),
	goGateway: live(z.string().default(DEFAULT_GO_GATEWAY))
		.description('OpenCode GO gateway base; /v1/usage is appended to it.'),
	commandCodeCredentialRef: live(z.string().role('credential-ref').default(DEFAULT_CC_CREDENTIAL))
		.description('Credential holding the Command Code API key. Empty follows the Command Code provider in Settings → Models (its apiKeyEnv), whatever reference name it uses.'),
	commandCodeBase: live(z.string().default(DEFAULT_CC_BASE))
		.description('Command Code API origin; the /alpha/* quota reads are appended to it.'),
	cacheMs: live(z.number().default(DEFAULT_CACHE_MS))
		.description('How long one quota reading is reused (milliseconds).'),
	balanceCacheMs: live(z.number().default(DEFAULT_BALANCE_CACHE_MS))
		.description('How long one DeepSeek balance reading is reused (milliseconds).'),
	providers: live(z.array(z.string()).default(DEFAULT_GO_PROVIDERS))
		.description('Model-provider ids that count as an OpenCode GO route.'),
	deepseekProviders: live(z.array(z.string()).default(DEFAULT_DEEPSEEK_PROVIDERS))
		.description('Model-provider ids that count as a DeepSeek direct route (balance).'),
	commandCodeProviders: live(z.array(z.string()).default(DEFAULT_CC_PROVIDERS))
		.description('Model-provider ids that count as a Command Code route.'),
	showWhenUnknown: live(z.boolean().default(true))
		.description('Show the quota panel before a Session reports any model route.'),
	injectSessionHeader: live(z.boolean().default(true))
		.description('Send x-opencode-session on OpenCode GO gateway requests (required by the gateway).'),
});

/**
 * Unwrap a cosmokit volatile reference.
 * @param {unknown} value - config value, possibly a live ref.
 * @returns {unknown} the plain value.
 */
function plain(value) {
	return value !== null && typeof value === 'object' && typeof (/** @type {any} */ (value).get) === 'function'
		? /** @type {any} */ (value).get()
		: value;
}

/**
 * Read one other loader entry's live config.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @param {string[]} names - entry id first, then package name.
 * @returns {Record<string, unknown> | undefined} resolved config, or undefined.
 */
function entryConfig(ctx, names) {
	const loader = /** @type {any} */ (ctx).loader ?? /** @type {any} */ (ctx.root)?.loader;
	if (!loader || typeof loader.entries !== 'function') return undefined;
	for (const entry of loader.entries()) {
		if (!entry?.fiber || entry.disabled) continue;
		const declared = entry.options?.id ?? entry.options?.name;
		if (declared !== undefined && names.includes(String(declared))) return entry.fiber.config;
		let qualified;
		try {
			qualified = entry.id;
		} catch {
			qualified = undefined;
		}
		if (qualified !== undefined && names.includes(String(qualified))) return entry.fiber.config;
	}
	return undefined;
}

/**
 * Preferred UI language, for the chat command's wording.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @returns {'zh' | 'en'} language tag.
 */
function localeOf(ctx) {
	const preference = plain(entryConfig(ctx, LOCALE_ENTRY)?.preference);
	return typeof preference === 'string' && preference.toLowerCase().startsWith('en') ? 'en' : 'zh';
}

/**
 * Resolve a provider's gateway base: its own pi-ai baseURL first, then config.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @param {string} fallback - configured gateway base.
 * @returns {(provider: string | undefined) => string | null} resolver.
 */
function makeBaseResolver(ctx, fallback) {
	return (provider) => {
		const providers = plain(entryConfig(ctx, LLM_ENTRY)?.providers);
		const configured = provider === undefined ? undefined : /** @type {any} */ (providers)?.[provider]?.baseURL;
		if (typeof configured === 'string' && configured.length > 0) return configured;
		return typeof fallback === 'string' && fallback.length > 0 ? fallback : null;
	};
}

/**
 * Read the OpenCode GO quota payload from the gateway.
 * @param {string} base - gateway base.
 * @param {string} key - API key.
 * @returns {Promise<unknown>} parsed payload.
 */
async function fetchGoQuota(base, key) {
	const response = await fetch(`${base.replace(/\/+$/, '')}/v1/usage`, {
		headers: { authorization: `Bearer ${key}` },
		signal: AbortSignal.timeout(15_000),
	});
	if (!response.ok) {
		const body = await response.text().catch(() => '');
		throw new Error(`gateway ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
	}
	const payload = await response.json();
	// The gateway only carries percentages. The Console status adds the plan
	// and the dollar amounts behind them; it is optional and never fatal.
	try {
		const extra = await readOpenCodeGoConsole(base, key);
		if (extra !== null) return { ...payload, ...extra };
	} catch {
		// keep the percentage-only payload
	}
	return payload;
}

/**
 * Mount the host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @param {Record<string, unknown>} [config] - resolved plugin config.
 * @returns {void}
 */
export function apply(ctx, config = {}) {
	/** @returns {any} resolved settings */
	const readConfig = () => {
		const own = /** @type {Record<string, unknown>} */ (config);
		const list = (value, fallback) => {
			const plainValue = plain(value);
			return Array.isArray(plainValue)
				? plainValue.map(String).filter((id) => id.length > 0)
				: [...fallback];
		};
		const text = (value, fallback) => (typeof plain(value) === 'string' ? String(plain(value)) : fallback);
		const number = (value, fallback) => (typeof plain(value) === 'number' ? Number(plain(value)) : fallback);
		return {
			goCredentialRef: text(own.goCredentialRef, DEFAULT_GO_CREDENTIAL),
			goGateway: text(own.goGateway, DEFAULT_GO_GATEWAY),
			commandCodeCredentialRef: text(own.commandCodeCredentialRef, DEFAULT_CC_CREDENTIAL),
			commandCodeBase: text(own.commandCodeBase, DEFAULT_CC_BASE),
			cacheMs: number(own.cacheMs, DEFAULT_CACHE_MS),
			balanceCacheMs: number(own.balanceCacheMs, DEFAULT_BALANCE_CACHE_MS),
			providers: list(own.providers, DEFAULT_GO_PROVIDERS),
			deepseekProviders: list(own.deepseekProviders, DEFAULT_DEEPSEEK_PROVIDERS),
			commandCodeProviders: list(own.commandCodeProviders, DEFAULT_CC_PROVIDERS),
			showWhenUnknown: plain(own.showWhenUnknown) !== false,
			injectSessionHeader: plain(own.injectSessionHeader) !== false,
		};
	};

	if (readConfig().injectSessionHeader) {
		installFetchWrapper();
		installStreamBinding(ctx, makeBaseResolver(ctx, readConfig().goGateway));
	}

	/** @type {Map<string, { at: number, payload: unknown }>} */
	const cache = new Map();
	/** @type {Map<string, Promise<unknown>>} */
	const inflight = new Map();
	/** A transient read failure keeps showing the last good reading for this long. */
	const STALE_MS = 5 * 60_000;

	/**
	 * Resolve a credential, with a message the chat command can print.
	 * @param {string} ref - credential name.
	 * @returns {Promise<string>} the key.
	 */
	const requireKey = async (ref) => {
		const key = (await ctx.credentials.resolve(ref))?.value ?? null;
		if (key === null || key === '') {
			throw new Error(localeOf(ctx) === 'en'
				? `no API key: set credential ${ref}`
				: `未配置 API key：请在 credential ${ref} 中设置`);
		}
		return key;
	};

	/** Value of one credential reference, trimmed, or null when unset/unusable. */
	const keyFromRef = async (ref) => {
		if (typeof ref !== 'string' || ref.trim().length === 0) return null;
		try {
			const hit = (await ctx.credentials.resolve(ref.trim()))?.value;
			const value = typeof hit === 'string' ? hit.trim() : '';
			return value.length > 0 ? value : null;
		} catch {
			return null;
		}
	};

	/** A stored record is only tried for Command Code after the API accepts the key. */
	const acceptedByCommandCode = async (base, key) => {
		try {
			const response = await fetch(`${base.replace(/\/+$/, '')}/alpha/whoami`, {
				headers: { authorization: `Bearer ${key}` },
				signal: AbortSignal.timeout(10_000),
			});
			await response.body?.cancel?.().catch?.(() => {});
			return response.ok;
		} catch {
			return false;
		}
	};

	/**
	 * Find the Command Code API key the way the user actually configured it:
	 *   1. this plugin's explicit `commandCodeCredentialRef`, when set;
	 *   2. the profile's Command Code provider(s) → their live `apiKeyEnv`,
	 *      whatever credential name the user typed there;
	 *   3. classic names this plugin used to assume;
	 *   4. Command-Code-named api-key records in the credential store, verified
	 *      by one read-only whoami call.
	 */
	const resolveCommandCodeKey = async (settings) => {
		const refs = [];
		const add = (ref) => {
			if (typeof ref !== 'string') return;
			const trimmed = ref.trim();
			if (trimmed.length > 0 && !refs.includes(trimmed)) refs.push(trimmed);
		};
		add(settings.commandCodeCredentialRef);
		const providers = plain(entryConfig(ctx, LLM_ENTRY)?.providers);
		for (const ref of commandCodeRefsFromConfig(providers, settings.commandCodeProviders)) add(ref);
		for (const ref of LEGACY_COMMAND_CODE_REFS) add(ref);
		for (const ref of refs) {
			const value = await keyFromRef(ref);
			if (value !== null) return value;
		}
		let records = [];
		try {
			records = typeof ctx.credentials.listRecords === 'function' ? await ctx.credentials.listRecords() : [];
		} catch {
			records = [];
		}
		for (const entry of records) {
			if (entry?.kind !== 'api-key' || !looksLikeCommandCodeRecord(entry.key)) continue;
			let record;
			try {
				record = await ctx.credentials.readRecord(entry.key);
			} catch {
				continue;
			}
			const value = keyFromCredentialRecord(record);
			if (value === null) continue;
			if (await acceptedByCommandCode(settings.commandCodeBase, value)) return value;
		}
		throw new Error(localeOf(ctx) === 'en'
			? 'no Command Code API key found: configure the Command Code provider in Settings → Models, or set the credential reference in this plugin\'s configuration'
			: '未找到 Command Code 的 API key：请在 设置 → 模型 里配置 Command Code 提供商，或在插件配置里指定凭据名');
	};

	/**
	 * Cached read, shared by the route and the command.
	 * @param {string} vendor - cache key.
	 * @param {number} ttl - freshness window.
	 * @param {() => Promise<unknown>} load - producer.
	 * @returns {Promise<unknown>} payload.
	 */
	const cached = async (vendor, ttl, load) => {
		const hit = cache.get(vendor);
		if (hit !== undefined && Date.now() - hit.at < ttl) return hit.payload;
		const running = inflight.get(vendor);
		if (running !== undefined) return running;
		const pending = load().then((payload) => {
			// A partial reading (some /alpha reads failed) must not replace a
			// complete one: the older numbers are better than a hole.
			const partial = Array.isArray(/** @type {any} */ (payload)?.failures)
				&& /** @type {any} */ (payload).failures.length > 0;
			if (!partial) cache.set(vendor, { at: Date.now(), payload });
			return payload;
		});
		inflight.set(vendor, pending);
		try {
			const payload = await pending;
			const partial = Array.isArray(/** @type {any} */ (payload)?.failures)
				&& /** @type {any} */ (payload).failures.length > 0;
			const last = cache.get(vendor);
			if (partial && last !== undefined && Date.now() - last.at < STALE_MS) return last.payload;
			return payload;
		} catch (error) {
			const last = cache.get(vendor);
			if (last !== undefined && Date.now() - last.at < STALE_MS) return last.payload;
			throw error;
		} finally {
			if (inflight.get(vendor) === pending) inflight.delete(vendor);
		}
	};

	const readGo = async () => {
		const settings = readConfig();
		return cached('go', settings.cacheMs, async () => fetchGoQuota(settings.goGateway, await requireKey(settings.goCredentialRef)));
	};

	const readCommandCode = async () => {
		const settings = readConfig();
		return cached('commandcode', settings.cacheMs, async () => readCommandCodeQuota(settings.commandCodeBase, await resolveCommandCodeKey(settings)));
	};

	const readBalance = async () => {
		const settings = readConfig();
		return cached('deepseek', settings.balanceCacheMs, async () => {
			const account = /** @type {any} */ (ctx).get?.('deepseekAccount');
			if (account === undefined || typeof account.getBalance !== 'function') {
				throw new Error(localeOf(ctx) === 'en' ? 'DeepSeek account service unavailable' : 'DeepSeek 账号服务不可用');
			}
			const outcome = await account.getBalance({
				version: '1.1.0',
				locale: localeOf(ctx),
				timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
			});
			const summary = walletSummary(outcome);
			if (summary === null) {
				throw new Error(localeOf(ctx) === 'en' ? 'not signed in to a DeepSeek account' : '未登录 DeepSeek 账号');
			}
			return summary;
		});
	};

	/**
	 * Register one JSON route.
	 * @param {string} path - absolute route path.
	 * @param {() => Promise<Record<string, unknown> | null>} load - payload producer.
	 * @param {string} label - effect label.
	 */
	const jsonRoute = (path, load, label) => {
		ctx.effect(() => ctx.webServer.register({
			kind: 'exact',
			path,
			handler: async (_request, response) => {
				response.setHeader('content-type', 'application/json; charset=utf-8');
				response.setHeader('cache-control', 'no-store');
				try {
					const payload = await load();
					response.end(JSON.stringify({ .../** @type {any} */ (payload), fetchedAt: Date.now() }));
				} catch (error) {
					response.statusCode = 502;
					response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
				}
			},
		}), label);
	};

	// Gate lists only, so the widget picks a mode before it fetches numbers.
	jsonRoute('/usage-switch/config', async () => {
		const settings = readConfig();
		return {
			providers: settings.providers,
			deepseekProviders: settings.deepseekProviders,
			commandCodeProviders: settings.commandCodeProviders,
			showWhenUnknown: settings.showWhenUnknown,
		};
	}, 'dsh-usage-switch: config route');

	jsonRoute('/usage-switch/go', async () => {
		const settings = readConfig();
		return {
			.../** @type {Record<string, unknown>} */ (await readGo()),
			gate: { providers: settings.providers, showWhenUnknown: settings.showWhenUnknown },
			wire: settings.injectSessionHeader ? wireStats() : null,
		};
	}, 'dsh-usage-switch: go route');

	jsonRoute('/usage-switch/commandcode', async () => readCommandCode(), 'dsh-usage-switch: commandcode route');

	jsonRoute('/usage-switch/deepseek', async () => readBalance(), 'dsh-usage-switch: deepseek route');

	ctx.effect(() => ctx.commands.register({
		name: 'quota',
		description: 'show every configured plan quota and balance',
		handler: async () => {
			const settings = readConfig();
			const language = localeOf(ctx);
			const [go, commandCode, wallet] = await Promise.allSettled([readGo(), readCommandCode(), readBalance()]);
			const lines = [];
			lines.push(go.status === 'fulfilled'
				? summarizeUsage(go.value, language)
				: `${language === 'en' ? 'OpenCode GO' : 'OpenCode GO'}：${go.reason instanceof Error ? go.reason.message : String(go.reason)}`);
			lines.push(commandCode.status === 'fulfilled'
				? summarizeCommandCode(commandCode.value, language)
				: `Command Code：${commandCode.reason instanceof Error ? commandCode.reason.message : String(commandCode.reason)}`);
			const walletLine = wallet.status === 'fulfilled'
				? (language === 'en' ? 'DeepSeek balance' : 'DeepSeek 余额') + ': ' + (() => {
					const value = /** @type {any} */ (wallet.value);
					const symbol = value.currency === 'USD' ? '$' : '¥';
					const bonus = value.bonus > 0 ? ` (+${symbol}${Number(value.bonus).toFixed(2)})` : '';
					return `${symbol}${Number(value.balance).toFixed(2)}${bonus}`;
				})()
				: `DeepSeek：${wallet.reason instanceof Error ? wallet.reason.message : String(wallet.reason)}`;
			lines.push(walletLine);
			if (settings.providers.length + settings.deepseekProviders.length + settings.commandCodeProviders.length === 0) {
				lines.push(language === 'en' ? 'no provider is gated to a vendor' : '没有配置任何 provider 归属');
			}
			return { kind: 'success', text: lines.join('\n') };
		},
	}), 'dsh-usage-switch: quota command');
}
