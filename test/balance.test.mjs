// Platform wallet projection: the shapes below are what
// deepseekAccount.getBalance() answers with (zod-validated decimal strings).
import { strict as assert } from 'node:assert'
import { describeWallet, walletSummary } from '../lib/balance.js'

const READY = {
  status: 'ready',
  value: [{ currency: 'CNY', balance: '12.3456' }],
  bonusWallets: [{ currency: 'CNY', balance: '1.5' }, { currency: 'USD', balance: '9' }],
}

const summary = walletSummary(READY)
assert.deepEqual(summary, { currency: 'CNY', balance: 12.3456, bonus: 1.5 }, 'CNY preferred, bonus summed per currency')

// USD is the fallback when no CNY wallet is present.
assert.deepEqual(
  walletSummary({ status: 'ready', value: [{ currency: 'USD', balance: '3' }], bonusWallets: [] }),
  { currency: 'USD', balance: 3, bonus: 0 },
)

// Signed out, incomplete, or unusable shapes resolve to null, never to zero.
assert.equal(walletSummary(null), null)
assert.equal(walletSummary({ status: 'signed-out' }), null)
assert.equal(walletSummary({ status: 'ready', value: [] }), null)
assert.equal(walletSummary({ status: 'ready' }), null)

// Unparseable decimals degrade to 0 instead of NaN leaking into the UI.
assert.deepEqual(
  walletSummary({ status: 'ready', value: [{ currency: 'CNY', balance: 'oops' }], bonusWallets: [] }),
  { currency: 'CNY', balance: 0, bonus: 0 },
)

// Chat text.
assert.match(describeWallet(summary, 'zh'), /¥12\.35/, 'rounded to fen')
assert.match(describeWallet(summary, 'zh'), /赠送 ¥1\.50/)
assert.match(describeWallet(summary, 'en'), /bonus \$|bonus ¥/)
assert.match(describeWallet(null, 'zh'), /未登录/)
assert.match(describeWallet(null, 'en'), /not signed in/)

console.log('balance-test: PASS')
