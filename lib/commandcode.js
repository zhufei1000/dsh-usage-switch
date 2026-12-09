/**
 * Command Code quota reader (host side).
 *
 * Command Code has no single quota endpoint: the numbers are spread across four
 * read-only `/alpha/*` reads, so this module folds them into the same window
 * shape the sidebar widget already renders for every vendor:
 *
 *   { usage: { rolling, weekly, monthly } }   // percent / status / resetsAt
 *
 * plus `plan`, `account` and a `summary` of the money behind the percentages.
 *
 * Percentages follow Command Code's own dashboard: `used ÷ (used + remaining)`,
 * and the monthly cap is that sum, so a rollover can never produce a percentage
 * that disagrees with the money shown next to it.
 *
 * @module dsh-usage-switch/commandcode
 */

/** Display order of the windows every Command Code plan shares today. */
export const COMMAND_CODE_WINDOWS = Object.freeze(['rolling', 'weekly', 'monthly']);

/** The four reads, in the order their failures are reported. */
export const READ_PATHS = Object.freeze([
	'/alpha/whoami',
	'/alpha/usage/summary',
	'/alpha/billing/credits',
	'/alpha/billing/subscriptions',
]);

/** Per-endpoint deadline. Command Code's own summary read has been seen at 14 s. */
export const READ_TIMEOUT_MS = 20_000;

/**
 * A finite number from a value that may be missing or a numeric string.
 * @param {unknown} value - candidate.
 * @param {number} fallback - used when the candidate is not finite.
 * @returns {number} the number.
 */
function num(value, fallback = 0) {
	const parsed = typeof value === 'number' ? value : Number(value);
	return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * Used share of a cap, clamped to 0-100. A non-positive cap reports 0 rather
 * than dividing: a plan with no window simply has nothing to show.
 * @param {number} used - amount consumed.
 * @param {number} cap - allowance.
 * @returns {number} percentage.
 */
function pct(used, cap) {
	if (!(cap > 0)) return 0;
	return Math.max(0, Math.min(100, (used / cap) * 100));
}

/**
 * `resetAt` arrives as epoch milliseconds; the widget expects an ISO instant.
 * @param {unknown} value - epoch millis, ISO string, or nothing.
 * @returns {string | null} ISO instant, or null.
 */
function isoFrom(value) {
	if (typeof value === 'string' && value.length > 0) {
		const parsed = Date.parse(value);
		return Number.isFinite(parsed) ? new Date(parsed).toISOString() : null;
	}
	const millis = num(value, Number.NaN);
	return Number.isFinite(millis) && millis > 0 ? new Date(millis).toISOString() : null;
}

/**
 * Fold the four payloads into the shared quota shape.
 * Pure, so the mapping is testable without a network call.
 * @param {{ whoami?: unknown, summary?: unknown, credits?: unknown, subscriptions?: unknown, failures?: string[] }} reads
 *   whatever each read answered (missing reads stay undefined).
 * @returns {Record<string, unknown>} `{ usage, plan, account, summary, failures? }`.
 * @throws {Error} when no credit or summary reading is available at all.
 */
export function foldCommandCode(reads) {
	const whoami = /** @type {any} */ (reads.whoami);
	const summary = /** @type {any} */ (reads.summary);
	const credits = /** @type {any} */ (reads.credits);
	const subscriptions = /** @type {any} */ (reads.subscriptions);
	const failures = Array.isArray(reads.failures) ? reads.failures : [];

	if (credits === undefined && summary === undefined) {
		const detail = failures.length > 0 ? failures.join('; ') : 'no quota data';
		throw new Error(`Command Code quota unavailable — ${detail}`);
	}

	const used = num(summary?.totalCost ?? summary?.totalCredits, 0);
	const remaining = num(credits?.credits?.monthlyCredits, 0)
		+ num(credits?.credits?.purchasedCredits, 0)
		+ num(credits?.credits?.freeCredits, 0);
	const monthlyCap = used + remaining;

	const five = credits?.windowLimits?.fiveHour;
	const week = credits?.windowLimits?.weekly;

	const usage = {
		rolling: {
			percent: pct(num(five?.used, 0), num(five?.cap, 0)),
			status: five?.exceeded === true ? 'exceeded' : 'ok',
			resetsAt: isoFrom(five?.resetAt),
		},
		weekly: {
			percent: pct(num(week?.used, 0), num(week?.cap, 0)),
			status: week?.exceeded === true ? 'exceeded' : 'ok',
			resetsAt: isoFrom(week?.resetAt),
		},
		monthly: {
			percent: pct(used, monthlyCap),
			status: remaining <= 0 && monthlyCap > 0 ? 'exhausted' : 'ok',
			resetsAt: isoFrom(subscriptions?.data?.currentPeriodEnd),
		},
	};

	return {
		usage,
		plan: subscriptions?.data?.planId ?? null,
		account: whoami?.user?.userName ?? whoami?.user?.name ?? null,
		summary: {
			used: Number(used.toFixed(6)),
			remaining: Number(remaining.toFixed(6)),
			cap: Number(monthlyCap.toFixed(6)),
			requests: num(summary?.totalCount, 0),
			successRate: num(summary?.successRate, 0),
			tokensIn: num(summary?.totalTokensIn, 0),
			tokensOut: num(summary?.totalTokensOut, 0),
		},
		...(failures.length > 0 ? { failures } : {}),
	};
}

/**
 * One read-only GET against the Command Code API.
 * @param {string} base - API origin.
 * @param {string} path - absolute path, e.g. `/alpha/billing/credits`.
 * @param {string} key - API key.
 * @returns {Promise<unknown>} parsed body.
 */
async function readJson(base, path, key) {
	const response = await fetch(`${base.replace(/\/+$/, '')}${path}`, {
		headers: { authorization: `Bearer ${key}` },
		signal: AbortSignal.timeout(READ_TIMEOUT_MS),
	});
	if (!response.ok) {
		const body = await response.text().catch(() => '');
		throw new Error(`${path} ${response.status}${body ? `: ${body.slice(0, 160)}` : ''}`);
	}
	return response.json();
}

/**
 * Perform the four reads and fold them.
 * @param {string} base - API origin.
 * @param {string} key - API key.
 * @returns {Promise<Record<string, unknown>>} folded payload.
 */
export async function readCommandCodeQuota(base, key) {
	const settled = await Promise.allSettled(READ_PATHS.map((path) => readJson(base, path, key)));
	const failures = settled
		.map((entry, index) => entry.status === 'rejected'
			? `${READ_PATHS[index].replace('/alpha/', '')}: ${entry.reason instanceof Error ? entry.reason.message : String(entry.reason)}`
			: null)
		.filter((line) => line !== null);
	const value = (index) => (settled[index].status === 'fulfilled' ? settled[index].value : undefined);
	return foldCommandCode({
		whoami: value(0),
		summary: value(1),
		credits: value(2),
		subscriptions: value(3),
		failures,
	});
}

/**
 * One-line quota summary for the chat command.
 * @param {unknown} payload - folded payload.
 * @param {'zh' | 'en'} locale - display language.
 * @returns {string} text ending without a trailing newline.
 */
export function summarizeCommandCode(payload, locale) {
	const zh = locale !== 'en';
	const record = /** @type {any} */ (payload);
	const usage = record?.usage;
	if (usage === null || typeof usage !== 'object') {
		return zh ? 'Command Code：响应中没有可显示的用量窗口。' : 'Command Code: the response carried no usage window.';
	}
	const short = { rolling: '5h', weekly: zh ? '周' : 'wk', monthly: zh ? '月' : 'mo' };
	const parts = [];
	for (const key of COMMAND_CODE_WINDOWS) {
		const window = usage[key];
		if (window === null || typeof window !== 'object' || typeof window.percent !== 'number') continue;
		parts.push(`${short[key]} ${window.percent.toFixed(1)}%`);
	}
	const plan = typeof record.plan === 'string' ? record.plan.replace(/^individual-/, '').toUpperCase() : null;
	const money = typeof record.summary?.used === 'number' && typeof record.summary?.cap === 'number' && record.summary.cap > 0
		? `$${record.summary.used.toFixed(2)}/$${record.summary.cap.toFixed(2)}`
		: null;
	const failed = Array.isArray(record.failures) && record.failures.length > 0
		? (zh ? `（${record.failures.length} 项读取失败）` : ` (${record.failures.length} read(s) failed)`)
		: '';
	const head = ['Command Code', plan, money].filter((part) => typeof part === 'string' && part.length > 0).join(' · ');
	return `${head}: ${parts.join(' · ')}${failed}`;
}
