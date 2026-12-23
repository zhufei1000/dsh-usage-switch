/**
 * OpenCode GO quota payload helpers (host side).
 *
 * The gateway answers `GET <base>/v1/usage` with
 *
 *   { usage: { rolling: {...}, weekly: {...}, monthly: {...} } }
 *
 * where every window carries `percent` (0-100), `status` ("ok" or a failure
 * word) and `resetsAt` (ISO instant). The three windows are plan-independent:
 * Go, Go Plus and Go Teams differ only in the dollar allowance behind the
 * percentages, so the same reading covers every tier. Windows this module does
 * not know yet are kept instead of dropped — a future tier that adds a fourth
 * window still renders.
 *
 * @module dsh-opencode-go-usage-gated/usage
 */

import { percentText } from './percent.js';

/** Display order of the windows the Go tiers share today. */
export const KNOWN_WINDOWS = Object.freeze(['rolling', 'weekly', 'monthly']);

/**
 * Normalize one raw window object.
 * @param {string} key - window key as the gateway spelled it.
 * @param {unknown} raw - window value.
 * @returns {{ key: string, percent: number | null, status: string, resetsAt: string | null } | null}
 *   null when the value carries no usable percentage.
 */
function normalizeWindow(key, raw) {
	if (raw === null || typeof raw !== 'object') return null;
	const value = /** @type {Record<string, unknown>} */ (raw);
	const percent = typeof value.percent === 'number' && Number.isFinite(value.percent)
		? Math.max(0, Math.min(100, value.percent))
		: null;
	if (percent === null) return null;
	return {
		key,
		percent,
		status: typeof value.status === 'string' && value.status.length > 0 ? value.status : 'ok',
		resetsAt: typeof value.resetsAt === 'string' ? value.resetsAt : null,
	};
}

/**
 * Read the payload into display rows: known windows in their documented order,
 * then any additional window the gateway starts reporting.
 * @param {unknown} payload - parsed gateway body.
 * @returns {{ windows: Array<{ key: string, percent: number | null, status: string, resetsAt: string | null }> }}
 *   normalized rows; `windows` is empty when the body has no usage object.
 */
export function normalizeUsage(payload) {
	const usage = payload !== null && typeof payload === 'object'
		? /** @type {Record<string, unknown>} */ (payload).usage
		: undefined;
	if (usage === null || typeof usage !== 'object') return { windows: [] };
	const record = /** @type {Record<string, unknown>} */ (usage);
	const keys = [
		...KNOWN_WINDOWS.filter((key) => key in record),
		...Object.keys(record).filter((key) => !KNOWN_WINDOWS.includes(key)),
	];
	const windows = [];
	for (const key of keys) {
		const window = normalizeWindow(key, record[key]);
		if (window !== null) windows.push(window);
	}
	return { windows };
}

/**
 * Turn a gateway window key into display text (`stepBudget` → `step budget`).
 * @param {string} key - window key.
 * @returns {string} humanized label.
 */
export function humanizeWindow(key) {
	return String(key)
		.replace(/[_-]+/g, ' ')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.trim()
		.toLowerCase();
}

/**
 * One-line quota summary for the chat command.
 * @param {unknown} payload - parsed gateway body.
 * @param {'zh' | 'en'} locale - display language.
 * @returns {string} text ending without a trailing newline.
 */
export function summarizeUsage(payload, locale) {
	const { windows } = normalizeUsage(payload);
	const zh = locale !== 'en';
	if (windows.length === 0) {
		return zh ? 'OpenCode GO：响应中没有可显示的用量窗口。' : 'OpenCode GO: the response carried no usage window.';
	}
	const short = { rolling: zh ? '5h' : '5h', weekly: zh ? '周' : 'wk', monthly: zh ? '月' : 'mo' };
	const parts = windows.map((window) => `${short[window.key] ?? humanizeWindow(window.key)} ${percentText(window.percent)}`);
	return `${zh ? 'OpenCode GO 用量' : 'OpenCode GO usage'}: ${parts.join(' · ')}`;
}
