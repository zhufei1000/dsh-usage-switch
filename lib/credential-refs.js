/**
 * Finding the Command Code API key without being told its name.
 *
 * Command Code is not a built-in DSH provider: every user adds it to the
 * `llm-pi-ai` entry themselves, and the credential reference name is whatever
 * they typed into `apiKeyEnv` (COMMAND_CODE_API_KEY, CC_KEY, GOAT_TOKEN, …).
 * Assuming one name made the widget blank for everyone who chose another.
 *
 * The profile's own provider entry is the authority: its `apiKeyEnv` is the
 * exact reference the harness uses to call the model, so reading it live works
 * for any name. The remaining helpers are fallbacks for hand-set credentials
 * and for providers authenticated through pi-ai's stored records.
 *
 * Pure and dependency-free so the discovery rules are testable.
 *
 * @module dsh-usage-switch/credential-refs
 */

/** Names to try when no provider entry names a reference (the plugin's own history, plus common hand pickings). */
export const LEGACY_COMMAND_CODE_REFS = Object.freeze([
	'COMMAND_CODE_API_KEY',
	'COMMANDCODE_API_KEY',
	'COMMAND_CODE_KEY',
	'COMMANDCODE_KEY',
	'COMMAND_CODE_TOKEN',
	'COMMAND_CODE',
	'COMMANDCODE',
	'CC_API_KEY',
	'CC_KEY',
	'GOAT_API_KEY',
]);

/** Whether a provider id, display name, base URL or credential name reads as Command Code. */
function mentionsCommandCode(text) {
	return typeof text === 'string' && /command[\s_-]*code|commandcode|goat/i.test(text);
}

/**
 * Credential references the profile's Command Code provider(s) read their keys from.
 *
 * Order: providers the plugin already counts as the Command Code route (by id),
 * then any provider whose base URL or display name says Command Code, then any
 * remaining provider whose `apiKeyEnv` itself looks like a Command Code key.
 *
 * @param {unknown} providers - `llm-pi-ai` entry's `providers` map, plain object.
 * @param {readonly string[]} [providerIds] - provider ids configured as the Command Code route.
 * @returns {string[]} candidate credential references, deduplicated, in try order.
 */
export function commandCodeRefsFromConfig(providers, providerIds = []) {
	const refs = [];
	const add = (value) => {
		if (typeof value !== 'string') return;
		const ref = value.trim();
		if (ref.length > 0 && !refs.includes(ref)) refs.push(ref);
	};
	if (providers === null || typeof providers !== 'object' || Array.isArray(providers)) return refs;

	const ids = Array.isArray(providerIds) ? providerIds.map(String) : [];
	const entries = Object.entries(providers).filter(([, cfg]) => cfg !== null && typeof cfg === 'object');
	const taken = new Set();
	const take = (cfg) => {
		if (taken.has(cfg)) return;
		taken.add(cfg);
		add(cfg.apiKeyEnv);
	};
	// 1) the route providers the plugin already counts, in configured order.
	for (const id of ids) {
		const cfg = providers[id];
		if (cfg !== null && typeof cfg === 'object') take(cfg);
	}
	// 2) providers whose base URL or display name says Command Code.
	for (const [, cfg] of entries) {
		const base = typeof cfg.baseURL === 'string' ? cfg.baseURL : '';
		const name = typeof cfg.displayName === 'string' ? cfg.displayName : '';
		if (mentionsCommandCode(base) || mentionsCommandCode(name)) take(cfg);
	}
	// 3) any remaining provider whose credential name itself reads Command Code.
	for (const [, cfg] of entries) {
		if (!taken.has(cfg) && mentionsCommandCode(cfg.apiKeyEnv)) add(cfg.apiKeyEnv);
	}
	return refs;
}

/**
 * Whether a stored credential record (`<scope>/<id>`) could hold a Command Code key.
 * Anything else is never sent to Command Code's API — a key for a different
 * provider must not leak there just because it happened to be stored.
 *
 * @param {unknown} key - credential record address.
 * @returns {boolean} true when the record belongs to Command Code.
 */
export function looksLikeCommandCodeRecord(key) {
	return typeof key === 'string' && mentionsCommandCode(key);
}

/**
 * Pull an API key out of a credential record, tolerating the two shapes the
 * harness stores: the plain `{ kind: 'api-key', key }` and pi-ai's wrapped
 * `{ type: 'api_key', key }` inside a grant payload.
 *
 * @param {unknown} record - value returned by `credentials.readRecord`.
 * @returns {string | null} the trimmed key, or null.
 */
export function keyFromCredentialRecord(record) {
	const read = (value) => (typeof value === 'string' && value.trim().length > 0 ? value.trim() : null);
	if (record === null || typeof record !== 'object') return null;
	const direct = read(/** @type {any} */ (record).key);
	if (direct !== null) return direct;
	const payload = /** @type {any} */ (record).payload;
	if (payload !== null && typeof payload === 'object') return read(payload.key);
	return null;
}
