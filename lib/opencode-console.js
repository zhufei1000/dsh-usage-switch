/**
 * OpenCode Console enrichment for the OpenCode GO panel.
 *
 * The public inference endpoint (`/zen/go/v1/usage`) only carries percentages.
 * The Console web app reads a richer status document from
 * `GET <origin>/console/api/go/status`, whose `access.meters` holds the dollar
 * amounts behind those percentages (`usedMicroCents` / `limitMicroCents`,
 * integer strings, 1 USD = 100,000,000 micro-cents). Request counts come from
 * the Console usage API (`/console/api/usage/models?from=…&to=…`), filtered to
 * the `opencode-go` provider.
 *
 * Both Console routes are internal to OpenCode's own web app rather than the
 * documented inference API, so every failure here is non-fatal: the caller
 * keeps the percentage-only payload and the panel simply shows no footer.
 *
 * @module dsh-usage-switch/opencode-console
 */

/** Micro-cents in one US dollar (OpenCode Console billing units). */
export const MICRO_CENTS_PER_DOLLAR = 100_000_000;

/**
 * Convert a Console micro-cent amount (number or integer string) to dollars.
 * @param {unknown} value - micro-cents.
 * @returns {number | null} dollars, or null when unusable.
 */
function dollars(value) {
	const parsed = typeof value === 'number' ? value : Number(value);
	return Number.isFinite(parsed) ? parsed / MICRO_CENTS_PER_DOLLAR : null;
}

/**
 * Sum the `opencode-go` requests in a `/usage/models` response.
 * @param {unknown} usage - parsed `/usage/models` body.
 * @returns {number | null} total requests, or null when the body is unusable.
 */
function goRequests(usage) {
	if (usage === null || typeof usage !== 'object') return null;
	const items = /** @type {any} */ (usage).items;
	if (!Array.isArray(items)) return null;
	let total = 0;
	for (const item of items) {
		if (item === null || typeof item !== 'object' || item.provider !== 'opencode-go') continue;
		const count = Number(item.totalRequests);
		if (Number.isFinite(count)) total += count;
	}
	return total;
}

/**
 * Fold the Console status and usage payloads into the footer shape the widget
 * already renders for Command Code: `{ plan, summary: { used, cap, requests? } }`.
 * Pure, so the mapping is testable without network access.
 * @param {unknown} status - parsed `/console/api/go/status` body.
 * @param {unknown} [usage] - parsed `/console/api/usage/models` body.
 * @returns {{ plan: string | null, summary: { used: number, cap: number, requests?: number } } | null}
 *   null when there is no active subscription allowance to show.
 */
export function foldOpenCodeConsole(status, usage) {
	if (status === null || typeof status !== 'object') return null;
	const record = /** @type {any} */ (status);
	const access = record.access;
	if (access === null || typeof access !== 'object') return null;
	const month = access.meters?.month;
	if (month === null || typeof month !== 'object') return null;
	const used = dollars(month.usedMicroCents);
	const cap = dollars(month.limitMicroCents);
	if (used === null || cap === null || !(cap > 0)) return null;

	const product = typeof record.product === 'string' ? record.product : null;
	const plan = product === 'go' ? 'GO'
		: product === 'go-plus' ? 'GO Plus'
			: product === 'go-teams' ? 'GO Teams'
				: product;
	const summary = { used, cap };
	const requests = goRequests(usage);
	if (requests !== null) summary.requests = requests;
	return { plan, summary };
}

/**
 * Format an instant as a UTC calendar date (`YYYY-MM-DD`), the form the
 * Console usage API's `from` / `to` query parameters expect.
 * @param {unknown} value - ISO string, epoch millis, or Date.
 * @returns {string | null} date, or null when invalid.
 */
function utcDate(value) {
	if (value === null || value === undefined) return null;
	const time = value instanceof Date ? value.getTime() : new Date(/** @type {any} */ (value)).getTime();
	return Number.isFinite(time) ? new Date(time).toISOString().slice(0, 10) : null;
}

/**
 * Read the Console status and current-period request count for an OpenCode GO
 * key. Returns null on any failure or when the subscription has no active
 * allowance (`access: null`), so callers can keep the percentage-only payload.
 * @param {string} gateway - OpenCode GO gateway base (e.g. `https://opencode.ai/zen/go`).
 * @param {string} key - OpenCode API key.
 * @param {Date} [now] - current time, for the request-count range.
 * @returns {Promise<{ plan: string | null, summary: { used: number, cap: number, requests?: number } } | null>}
 */
export async function readOpenCodeGoConsole(gateway, key, now = new Date()) {
	let origin;
	try {
		origin = new URL(gateway).origin;
	} catch {
		return null;
	}
	const consoleBase = `${origin}/console`;
	const headers = { authorization: `Bearer ${key}`, accept: 'application/json' };
	let status;
	try {
		const response = await fetch(`${consoleBase}/api/go/status`, { headers, signal: AbortSignal.timeout(10_000) });
		if (!response.ok) return null;
		status = await response.json();
	} catch {
		return null;
	}
	const access = status?.access;
	if (access === null || typeof access !== 'object') return null;

	let usage;
	const from = utcDate(access.startsAt);
	const endsAt = access.endsAt === null || access.endsAt === undefined ? null : new Date(access.endsAt);
	const to = utcDate(endsAt !== null && Number.isFinite(endsAt.getTime()) && endsAt.getTime() < now.getTime() ? endsAt : now);
	if (from !== null && to !== null) {
		try {
			const response = await fetch(`${consoleBase}/api/usage/models?from=${from}&to=${to}`, { headers, signal: AbortSignal.timeout(10_000) });
			if (response.ok) usage = await response.json();
		} catch {
			// Request count is optional; keep the dollar summary.
		}
	}
	return foldOpenCodeConsole(status, usage);
}
