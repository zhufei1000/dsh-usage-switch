/**
 * `x-opencode-session` wire header (host side).
 *
 * The GO gateway rejects chat requests that arrive without an
 * `x-opencode-session` header (`400 {"type":"MissingSessionID"}`). The pi-ai
 * adapter behind the `opencode-go` route does not send one, so this module
 * supplies it without touching any installed DSH file:
 *
 * 1. `install()` wraps `globalThis.fetch` once. A request is stamped only when
 *    the async context of the call carries a session id AND the request URL
 *    belongs to that call's gateway base. Every other request in the process
 *    is passed through untouched.
 * 2. The context is opened by the `llm/stream` waterfall: DSH hands the handler
 *    the Session id it is about to stream for, and we run the returned stream's
 *    iterations inside `AsyncLocalStorage`, so the fetch issued while the
 *    adapter pulls its first chunk still sees them.
 *
 * The state object lives on a global symbol so a re-apply (HMR, plugin
 * toggling) reuses one wrapper and its counters instead of stacking layers.
 *
 * @module dsh-opencode-go-usage-gated/wire
 */

import { AsyncLocalStorage } from 'node:async_hooks';

const STATE_KEY = Symbol.for('dsh-go-gated:wire');

/**
 * Process-wide injector state: the async context store, whether the fetch
 * wrapper is installed, and the counters the usage route reports.
 * @returns {{
 *   store: AsyncLocalStorage<{ sessionId: string, base: string }>,
 *   patched: boolean,
 *   injected: number,
 *   streams: number,
 *   lastStream: { at: number, provider: string | null, sessionId: boolean, base: string | null } | null,
 * }}
 */
function state() {
	const holder = /** @type {Record<symbol, unknown>} */ (globalThis);
	const existing = holder[STATE_KEY];
	if (existing !== undefined) return /** @type {any} */ (existing);
	const created = {
		store: new AsyncLocalStorage(),
		patched: false,
		injected: 0,
		streams: 0,
		lastStream: null,
	};
	holder[STATE_KEY] = created;
	return created;
}

/**
 * Read the URL out of a fetch input without stringifying a Request.
 * @param {RequestInfo | URL} input - fetch input.
 * @returns {string} absolute or relative URL text.
 */
function inputUrl(input) {
	if (typeof input === 'string') return input;
	if (typeof URL !== 'undefined' && input instanceof URL) return input.href;
	if (input !== null && typeof input === 'object' && 'url' in input) return String(input.url);
	return String(input);
}

/**
 * Whether `url` targets `base`, ignoring trailing slashes on either side.
 * @param {string} url - request URL.
 * @param {string} base - gateway base of the call being streamed.
 * @returns {boolean} true when the header belongs on this request.
 */
function underBase(url, base) {
	const root = String(base ?? '').replace(/\/+$/, '');
	if (root.length === 0) return false;
	return url === root || url.startsWith(`${root}/`);
}

/**
 * Wrap `globalThis.fetch` once for the whole process.
 * @returns {void}
 */
export function installFetchWrapper() {
	const shared = state();
	if (shared.patched) return;
	const passThrough = globalThis.fetch;
	shared.patched = true;
	globalThis.fetch = function gatedFetch(input, init) {
		const context = shared.store.getStore();
		if (context !== undefined && context.sessionId !== '' && underBase(inputUrl(input), context.base)) {
			const existing = init?.headers ?? (input !== null && typeof input === 'object' && 'headers' in input ? input.headers : undefined);
			const headers = new Headers(existing);
			if (!headers.has('x-opencode-session')) {
				headers.set('x-opencode-session', context.sessionId);
				shared.injected += 1;
			}
			init = { ...init, headers };
		}
		return passThrough.call(this, input, init);
	};
}

/**
 * Run one stream inside a session context.
 * @template T
 * @param {AsyncIterable<T>} stream - stream returned by the next `llm/stream` handler.
 * @param {{ sessionId: string, base: string }} context - per-call facts.
 * @returns {AsyncIterable<T>} a wrapper that runs every iteration inside the context.
 */
function bindContext(stream, context) {
	const inner = stream[Symbol.asyncIterator]();
	const call = (method, args) => {
		const fn = inner[method];
		if (typeof fn !== 'function') return Promise.resolve({ done: true });
		return state().store.run(context, () => Promise.resolve(fn.call(inner, ...args)));
	};
	return {
		[Symbol.asyncIterator]() { return this; },
		next: (...args) => call('next', args),
		return: (...args) => call('return', args),
		throw: (...args) => call('throw', args),
	};
}

/**
 * Install the `llm/stream` waterfall hook that opens the session context.
 * @param {import('@deepseek-ai/cordis').Context} ctx - host context.
 * @param {(provider: string | undefined) => string | null} baseOf - resolves the
 *   gateway base for the provider about to be streamed; null means "unknown,
 *   leave the request alone".
 * @returns {void}
 */
export function installStreamBinding(ctx, baseOf) {
	const shared = state();
	ctx.on('llm/stream', (options, next) => {
		const sessionId = options.sessionId === undefined ? undefined : String(options.sessionId);
		const base = baseOf(options.provider);
		shared.streams += 1;
		shared.lastStream = {
			at: Date.now(),
			provider: options.provider ?? null,
			sessionId: sessionId !== undefined,
			base,
		};
		if (sessionId === undefined || base === null || base.length === 0) return next();
		return bindContext(next(), { sessionId, base });
	});
}

/**
 * Runtime counters for the usage route, so a deployment that cannot inject can
 * be told where the chain stopped.
 * @returns {{ injected: number, streams: number, lastStream: unknown }} counters.
 */
export function wireStats() {
	const shared = state();
	return {
		injected: shared.injected,
		streams: shared.streams,
		lastStream: shared.lastStream === null ? null : { ...shared.lastStream },
	};
}
