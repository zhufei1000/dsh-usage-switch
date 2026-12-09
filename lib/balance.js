/**
 * DeepSeek wallet projection (host side).
 *
 * `deepseekAccount.getBalance()` answers with the signed-in Platform account's
 * wallets:
 *
 *   { status: 'ready', value: Wallet[], bonusWallets: Wallet[] }
 *   Wallet = { currency: 'CNY' | 'USD', balance: '<decimal string>' }
 *
 * `value` holds the recharge wallets and `bonusWallets` the granted ones. This
 * module picks the wallet the badge should show (CNY first, then USD) and sums
 * the bonus in the same currency, so the widget never mixes currencies.
 *
 * @module dsh-opencode-go-usage-gated/balance
 */

/**
 * Numeric value of one wallet balance string.
 * @param {unknown} value - decimal string as the Platform sends it.
 * @returns {number} finite number, 0 when unparseable.
 */
function amountOf(value) {
	const parsed = typeof value === 'string' ? Number(value) : Number.NaN;
	return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * Prefer CNY, then USD, then whatever the account happens to hold.
 * @param {Array<{ currency: string, balance: string }>} wallets - candidate wallets.
 * @returns {{ currency: string, balance: string } | null} chosen wallet.
 */
function pick(wallets) {
	if (!Array.isArray(wallets) || wallets.length === 0) return null;
	return wallets.find((wallet) => wallet.currency === 'CNY')
		?? wallets.find((wallet) => wallet.currency === 'USD')
		?? wallets[0];
}

/**
 * Reduce an account balance outcome to the values the badge renders.
 * @param {unknown} outcome - `getBalance()` result.
 * @returns {{ currency: string, balance: number, bonus: number } | null}
 *   null when the account is signed out or the shape is unusable.
 */
export function walletSummary(outcome) {
	if (outcome === null || typeof outcome !== 'object') return null;
	const record = /** @type {{ status?: unknown, value?: unknown, bonusWallets?: unknown }} */ (outcome);
	if (record.status !== 'ready') return null;
	const main = pick(/** @type {any} */ (record.value));
	if (main === null) return null;
	const bonusList = Array.isArray(record.bonusWallets) ? record.bonusWallets : [];
	const bonus = bonusList
		.filter((wallet) => wallet !== null && typeof wallet === 'object' && wallet.currency === main.currency)
		.reduce((sum, wallet) => sum + amountOf(wallet.balance), 0);
	return { currency: main.currency, balance: amountOf(main.balance), bonus };
}

/**
 * One-line wallet text for the chat command.
 * @param {{ currency: string, balance: number, bonus: number } | null} summary - wallet summary.
 * @param {'zh' | 'en'} locale - display language.
 * @returns {string} text, never empty.
 */
export function describeWallet(summary, locale) {
	const zh = locale !== 'en';
	if (summary === null) return zh ? 'DeepSeek：未登录或余额不可用。' : 'DeepSeek: not signed in, or no balance available.';
	const symbol = summary.currency === 'USD' ? '$' : '¥';
	const bonus = summary.bonus > 0 ? (zh ? `（赠送 ${symbol}${summary.bonus.toFixed(2)}）` : ` (bonus ${symbol}${summary.bonus.toFixed(2)})`) : '';
	return `${zh ? 'DeepSeek 余额' : 'DeepSeek balance'}: ${symbol}${summary.balance.toFixed(2)}${bonus}`;
}
