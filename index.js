/**
 * dsh-opencode-go-usage-gated — host half.
 *
 * Owns three things:
 *  - `GET /go-gated/usage`: a same-origin proxy for the GO quota endpoint, so
 *    the browser never sees the API key. The response also carries the gate
 *    settings the client widget needs (which model providers count as a GO
 *    route, and what to do before the Session reports one).
 *  - `/goquota`: the same numbers as chat text.
 *  - the `x-opencode-session` wire header the GO gateway demands on chat
 *    requests (see lib/wire.js).
 *
 * Config is read on every request, so editing the plugin config in
 * Settings → Plugins applies without remounting the plugin.
 *
 * @module dsh-opencode-go-usage-gated
 */

import z from '@deepseek-ai/schemastery';
import { summarizeUsage } from './lib/usage.js';
import { walletSummary } from './lib/balance.js';
import { installFetchWrapper, installStreamBinding, wireStats } from './lib/wire.js';

export const name = 'dsh-opencode-go-usage-gated';

/** Services this entry needs before it may run. */
export const inject = ['webServer', 'commands', 'credentials'];

const DEFAULT_CREDENTIAL_REF = 'OPENCODE_GO_API_KEY';
const DEFAULT_GATEWAY = 'https://opencode.ai/zen/go';
const DEFAULT_CACHE_MS = 45_000;
const DEFAULT_PROVIDERS = ['opencode-go'];
const DEFAULT_DEEPSEEK_PROVIDERS = ['deepseek-account', 'deepseek'];
const DEFAULT_BALANCE_CACHE_MS = 60_000;

/**
 * Adapter owned by the `opencode-go` route; its gateway base is the authoritative
 * one when the profile overrides it.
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
	credentialRef: live(z.string().role('credential-ref').default(DEFAULT_CREDENTIAL_REF))
		.description('Credential holding the OpenCode GO API key.'),
	gatewayBase: live(z.string().default(DEFAULT_GATEWAY))
		.description('Gateway base; /v1/usage is appended to it.'),
	cacheMs: live(z.number().default(DEFAULT_CACHE_MS))
		.description('How long one gateway reading is reused (milliseconds).'),
	providers: live(z.array(z.string()).default(DEFAULT_PROVIDERS))
		.description('Model-provider ids that count as an OpenCode GO route.'),
	deepseekProviders: live(z.array(z.string()).default(DEFAULT_DEEPSEEK_PROVIDERS))
		.description('Model-provider ids that count as a DeepSeek direct route (shows the account balance).'),
	balanceCacheMs: live(z.number().default(DEFAULT_BALANCE_CACHE_MS))
		.description('How long one DeepSeek balance reading is reused (milliseconds).'),
	showWhenUnknown: live(z.boolean().default(true))
		.description('Show the widget before a Session reports any model route.'),
	injectSessionHeader: live(z.boolean().default(true))
		.description('Send x-opencode-session on GO gateway chat requests (required by the gateway).'),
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
		const configured = provider === undefined
			? undefined
			: /** @type {any} */ (providers)?.[provider]?.baseURL;
		if (typeof configured === 'string' && configured.length > 0) return configured;
		return typeof fallback === 'string' && fallback.length > 0 ? fallback : null;
	};
}

/**
 * Read the quota payload from the gateway.
 * @param {string} base - gateway base.
 * @param {string} key - API key.
 * @returns {Promise<unknown>} parsed payload.
 */
async function fetchQuota(base, key) {
	const url = `${base.replace(/\/+$/, '')}/v1/usage`;
	const response = await fetch(url, {
		headers: { authorization: `Bearer ${key}` },
		signal: AbortSignal.timeout(15_000),
	});
	if (!response.ok) {
		const body = await response.text().catch(() => '');
		throw new Error(`gateway ${response.status}${body ? `: ${body.slice(0, 200)}` : ''}`);
	}
	return response.json();
}

/**
 * Mount the host half.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @param {Record<string, unknown>} [config] - resolved plugin config.
 * @returns {void}
 */
export function apply(ctx, config = {}) {
	/** @returns {{ credentialRef: string, gatewayBase: string, cacheMs: number, providers: string[], showWhenUnknown: boolean, injectSessionHeader: boolean }} */
	const readConfig = () => {
		const own = /** @type {Record<string, unknown>} */ (config);
		const providers = plain(own.providers);
		const deepseekProviders = plain(own.deepseekProviders);
		return {
			credentialRef: typeof plain(own.credentialRef) === 'string' ? String(plain(own.credentialRef)) : DEFAULT_CREDENTIAL_REF,
			gatewayBase: typeof plain(own.gatewayBase) === 'string' ? String(plain(own.gatewayBase)) : DEFAULT_GATEWAY,
			cacheMs: typeof plain(own.cacheMs) === 'number' ? Number(plain(own.cacheMs)) : DEFAULT_CACHE_MS,
			providers: Array.isArray(providers)
				? providers.map(String).filter((id) => id.length > 0)
				: [...DEFAULT_PROVIDERS],
			deepseekProviders: Array.isArray(deepseekProviders)
				? deepseekProviders.map(String).filter((id) => id.length > 0)
				: [...DEFAULT_DEEPSEEK_PROVIDERS],
			balanceCacheMs: typeof plain(own.balanceCacheMs) === 'number' ? Number(plain(own.balanceCacheMs)) : DEFAULT_BALANCE_CACHE_MS,
			showWhenUnknown: plain(own.showWhenUnknown) !== false,
			injectSessionHeader: plain(own.injectSessionHeader) !== false,
		};
	};

	if (readConfig().injectSessionHeader) {
		installFetchWrapper();
		installStreamBinding(ctx, makeBaseResolver(ctx, readConfig().gatewayBase));
	}

	/** Last successful reading, shared by the route and the command. */
	let cached = /** @type {{ at: number, payload: unknown } | null} */ (null);
	let inflight = /** @type {Promise<unknown> | null} */ (null);

	/** @returns {Promise<unknown>} */
	const readQuota = async () => {
		const settings = readConfig();
		if (cached !== null && Date.now() - cached.at < settings.cacheMs) return cached.payload;
		if (inflight !== null) return inflight;
		const key = (await ctx.credentials.resolve(settings.credentialRef))?.value ?? null;
		if (key === null || key === '') {
			throw new Error(localeOf(ctx) === 'en'
				? `no API key: set credential ${settings.credentialRef}`
				: `未配置 API key：请在 credential ${settings.credentialRef} 中设置`);
		}
		const pending = fetchQuota(settings.gatewayBase, key).then((payload) => {
			cached = { at: Date.now(), payload };
			return payload;
		});
		inflight = pending;
		try {
			return await pending;
		} finally {
			if (inflight === pending) inflight = null;
		}
	};

	// ── DeepSeek balance ───────────────────────────────────────────────────
	// The direct route is paid from the signed-in DSH account, so the widget
	// asks the account service instead of any gateway: same credential the
	// rest of the harness uses, no key handling here.
	let balanceCached = /** @type {{ at: number, summary: unknown } | null} */ (null);

	/** @returns {Promise<{ currency: string, balance: number, bonus: number }>} */
	const readBalance = async () => {
		const settings = readConfig();
		if (balanceCached !== null && Date.now() - balanceCached.at < settings.balanceCacheMs) {
			return /** @type {any} */ (balanceCached.summary);
		}
		const account = /** @type {any} */ (ctx).get?.('deepseekAccount');
		if (account === undefined || typeof account.getBalance !== 'function') {
			throw new Error(localeOf(ctx) === 'en' ? 'DeepSeek account service unavailable' : 'DeepSeek 账号服务不可用');
		}
		const outcome = await account.getBalance({
			version: '1.0.0',
			locale: localeOf(ctx),
			timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
		});
		const summary = walletSummary(outcome);
		if (summary === null) {
			throw new Error(localeOf(ctx) === 'en' ? 'not signed in to a DeepSeek account' : '未登录 DeepSeek 账号');
		}
		balanceCached = { at: Date.now(), summary };
		return summary;
	};

	// Both registrations run inside ctx.effect so disabling, reloading or
	// HMR-reapplying this entry releases its route and command. A bare
	// register() leaks them, and the next enable then collides on the same path.
	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: '/go-gated/usage',
		handler: async (_request, response) => {
			response.setHeader('content-type', 'application/json; charset=utf-8');
			response.setHeader('cache-control', 'no-store');
			const settings = readConfig();
			try {
				const payload = await readQuota();
				response.end(JSON.stringify({
					.../** @type {Record<string, unknown>} */ (payload),
					fetchedAt: Date.now(),
					gate: {
						providers: settings.providers,
						deepseekProviders: settings.deepseekProviders,
						showWhenUnknown: settings.showWhenUnknown,
					},
					wire: settings.injectSessionHeader ? wireStats() : null,
				}));
			} catch (error) {
				response.statusCode = 502;
				response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
			}
		},
	}), 'dsh-opencode-go-usage-gated: usage route');

	// Gate settings alone, so the widget can pick a mode before it fetches any
	// numbers (the two data routes answer different providers, not both).
	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: '/go-gated/config',
		handler: async (_request, response) => {
			response.setHeader('content-type', 'application/json; charset=utf-8');
			response.setHeader('cache-control', 'no-store');
			const settings = readConfig();
			response.end(JSON.stringify({
				providers: settings.providers,
				deepseekProviders: settings.deepseekProviders,
				showWhenUnknown: settings.showWhenUnknown,
			}));
		},
	}), 'dsh-opencode-go-usage-gated: config route');

	ctx.effect(() => ctx.webServer.register({
		kind: 'exact',
		path: '/go-gated/deepseek',
		handler: async (_request, response) => {
			response.setHeader('content-type', 'application/json; charset=utf-8');
			response.setHeader('cache-control', 'no-store');
			try {
				const summary = await readBalance();
				response.end(JSON.stringify({ ...summary, fetchedAt: Date.now() }));
			} catch (error) {
				response.statusCode = 502;
				response.end(JSON.stringify({ error: error instanceof Error ? error.message : String(error) }));
			}
		},
	}), 'dsh-opencode-go-usage-gated: deepseek route');

	ctx.effect(() => ctx.commands.register({
		name: 'goquota',
		description: 'show OpenCode GO plan usage (5h / weekly / monthly)',
		handler: async () => {
			try {
				const payload = await readQuota();
				return { kind: 'success', text: summarizeUsage(payload, localeOf(ctx)) };
			} catch (error) {
				return { kind: 'error', text: error instanceof Error ? error.message : String(error) };
			}
		},
	}), 'dsh-opencode-go-usage-gated: goquota command');
}
