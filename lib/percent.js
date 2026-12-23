/**
 * Percent text shared by the host command summaries, mirroring the client's
 * `percentText`: real usage below 1% must never be rounded down to "0%".
 *
 *   - true zero → "0%"
 *   - 0 < x < 0.05 → "<0.1%"
 *   - 0.05 ≤ x < 1 → one decimal ("0.3%")
 *   - x ≥ 1 → integer percent ("44%"), clamped at "100%"
 *
 * @param {unknown} percent - percentage in 0-100.
 * @returns {string} display text including the percent sign.
 */
export function percentText(percent) {
	const value = Number(percent);
	if (!Number.isFinite(value) || value <= 0) return '0%';
	if (value >= 100) return '100%';
	if (value < 1) return value < 0.05 ? '<0.1%' : `${value.toFixed(1)}%`;
	return `${Math.round(value)}%`;
}
