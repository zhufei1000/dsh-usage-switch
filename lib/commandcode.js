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

import { percentText } from './percent.js';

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

	// A failed read is UNKNOWN, never zero: one flaky /alpha/billing/credits
	// response must not turn a healthy month into "100% used" (zero remaining
	// used to make the whole month look spent) or a failed summary into 0%.
	const hasSummary = summary !== undefined;
	const hasCredits = credits !== undefined;

	const used = hasSummary ? num(summary?.totalCost ?? summary?.totalCredits, 0) : null;
	const remaining = hasCredits
		? num(credits?.credits?.monthlyCredits, 0)
			+ num(credits?.credits?.purchasedCredits, 0)
			+ num(credits?.credits?.freeCredits, 0)
		: null;
	const monthlyCap = used !== null && remaining !== null ? used + remaining : null;

	/** One rate window from the credits read, or an unknown window when it is missing. */
	const windowOf = (source) => (hasCredits && source !== undefined && source !== null
		? {
			percent: pct(num(source?.used, 0), num(source?.cap, 0)),
			status: source?.exceeded === true ? 'exceeded' : 'ok',
			resetsAt: isoFrom(source?.resetAt),
		}
		: { percent: null, status: 'unknown', resetsAt: null });

	const usage = {
		rolling: windowOf(credits?.windowLimits?.fiveHour),
		weekly: windowOf(credits?.windowLimits?.weekly),
		monthly: {
			percent: monthlyCap !== null ? pct(used, monthlyCap) : null,
			status: monthlyCap !== null ? (remaining <= 0 && monthlyCap > 0 ? 'exhausted' : 'ok') : 'unknown',
			resetsAt: isoFrom(subscriptions?.data?.currentPeriodEnd),
		},
	};

	/** Money behind the percentage; only the parts this run actually read. */
	const summaryOut = {
		used: used !== null ? Number(used.toFixed(6)) : null,
		remaining: remaining !== null ? Number(remaining.toFixed(6)) : null,
		cap: monthlyCap !== null ? Number(monthlyCap.toFixed(6)) : null,
		requests: hasSummary ? num(summary?.totalCount, 0) : null,
		successRate: hasSummary ? num(summary?.successRate, 0) : null,
		tokensIn: hasSummary ? num(summary?.totalTokensIn, 0) : null,
		tokensOut: hasSummary ? num(summary?.totalTokensOut, 0) : null,
	};

	return {
		usage,
		plan: subscriptions?.data?.planId ?? null,
		account: whoami?.user?.userName ?? whoami?.user?.name ?? null,
		summary: summaryOut,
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

/** A slow read is not retried: the deadline already cost enough time. */
const RETRY_WINDOW_MS = 8_000;

/**
 * One read with a single fast retry. Command Code's /alpha reads occasionally
 * drop a connection under four parallel requests (seen roughly twice in five
 * bursts); a quick second attempt fixes it without paying a timeout twice.
 * @param {string} base - API origin.
 * @param {string} path - absolute path.
 * @param {string} key - API key.
 * @returns {Promise<unknown>} parsed body.
 */
async function readJsonRetry(base, path, key) {
	const started = Date.now();
	try {
		return await readJson(base, path, key);
	} catch (error) {
		if (Date.now() - started > RETRY_WINDOW_MS) throw error;
		await new Promise((resolve) => setTimeout(resolve, 400));
		return readJson(base, path, key);
	}
}

/**
 * Perform the four reads and fold them.
 * @param {string} base - API origin.
 * @param {string} key - API key.
 * @returns {Promise<Record<string, unknown>>} folded payload.
 */
export async function readCommandCodeQuota(base, key) {
	const settled = await Promise.allSettled(READ_PATHS.map((path) => readJsonRetry(base, path, key)));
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
		parts.push(`${short[key]} ${percentText(window.percent)}`);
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
