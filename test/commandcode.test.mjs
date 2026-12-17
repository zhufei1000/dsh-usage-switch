// Command Code folding: four /alpha reads become the shared window shape.
import { strict as assert } from 'node:assert'
import { foldCommandCode, summarizeCommandCode, COMMAND_CODE_WINDOWS } from '../lib/commandcode.js'

const NOW = 1_800_000_000_000
const READS = {
  whoami: { user: { userName: 'neo' } },
  summary: { totalCredits: 10, totalCost: 10, totalCount: 42, successRate: 0.98, totalTokensIn: 1000, totalTokensOut: 2000 },
  credits: {
    credits: { monthlyCredits: 20, purchasedCredits: 5, freeCredits: 5 },
    windowLimits: {
      fiveHour: { used: 1, cap: 10, exceeded: false, resetAt: NOW + 3 * 3600_000 },
      weekly: { used: 20, cap: 40, exceeded: true, resetAt: NOW + 3 * 86_400_000 },
    },
  },
  subscriptions: { data: { planId: 'individual-pro', currentPeriodEnd: NOW + 12 * 86_400_000 } },
}

const folded = foldCommandCode(READS)
assert.deepEqual(Object.keys(folded.usage), [...COMMAND_CODE_WINDOWS], 'windows in documented order')
assert.equal(folded.usage.rolling.percent, 10, '5h = used / cap')
assert.equal(folded.usage.rolling.status, 'ok')
assert.equal(new Date(folded.usage.rolling.resetsAt).getTime(), NOW + 3 * 3600_000, 'epoch millis → ISO')
assert.equal(folded.usage.weekly.percent, 50)
assert.equal(folded.usage.weekly.status, 'exceeded', 'exceeded flag survives')
assert.equal(folded.usage.monthly.percent, 25, 'monthly = used / (used + remaining)')
assert.equal(folded.usage.monthly.status, 'ok')
assert.equal(folded.plan, 'individual-pro')
assert.equal(folded.account, 'neo')
assert.deepEqual(
  { used: folded.summary.used, remaining: folded.summary.remaining, cap: folded.summary.cap },
  { used: 10, remaining: 30, cap: 40 },
)
assert.equal(folded.failures, undefined, 'no failures key when every read succeeded')

// Exhausted month: nothing left.
const exhausted = foldCommandCode({
  summary: { totalCredits: 40, totalCost: 40 },
  credits: { credits: { monthlyCredits: 0 }, windowLimits: {} },
})
assert.equal(exhausted.usage.monthly.percent, 100)
assert.equal(exhausted.usage.monthly.status, 'exhausted')

// Partial reads still produce a payload, and the failures travel with it.
const partial = foldCommandCode({
  summary: { totalCredits: 5, totalCost: 5 },
  credits: { credits: { monthlyCredits: 5 } },
  failures: ['credits: 502'],
})
assert.equal(partial.usage.monthly.percent, 50)
assert.deepEqual(partial.failures, ['credits: 502'])

// Nothing usable at all is an error, not an empty panel.
assert.throws(() => foldCommandCode({ failures: ['summary: timeout'] }), /Command Code quota unavailable/)
assert.throws(() => foldCommandCode({}), /Command Code quota unavailable/)

// A failed credits read is unknown, never "100% used": one flaky /alpha read
// must not report an exhausted month.
const noCredits = foldCommandCode({ summary: { totalCredits: 10, totalCost: 10 }, failures: ['credits: 502'] })
assert.equal(noCredits.usage.monthly.percent, null, 'month unknown without the credits read')
assert.equal(noCredits.usage.monthly.status, 'unknown')
assert.equal(noCredits.usage.rolling.percent, null)
assert.equal(noCredits.usage.weekly.percent, null)
assert.equal(noCredits.summary.used, 10, 'the summary read still shows the spend')
assert.equal(noCredits.summary.remaining, null, 'remaining unknown, not zero')
assert.equal(noCredits.summary.cap, null)
assert.deepEqual(noCredits.failures, ['credits: 502'])

// A failed summary read is unknown too, not 0% used.
const noSummary = foldCommandCode({ credits: { credits: { monthlyCredits: 5 } }, failures: ['summary: timeout'] })
assert.equal(noSummary.usage.monthly.percent, null)
assert.equal(noSummary.usage.monthly.status, 'unknown')
assert.equal(noSummary.usage.rolling.percent, null, 'a payload without window limits stays unknown')
assert.equal(noSummary.summary.used, null)
assert.equal(noSummary.summary.remaining, 5)

// Chat text.
const text = summarizeCommandCode(folded, 'zh')
assert.match(text, /Command Code/)
assert.match(text, /PRO/)
assert.match(text, /\$10\.00\/\$40\.00/)
assert.match(text, /5h 10\.0%/)
const english = summarizeCommandCode(folded, 'en')
assert.match(english, /wk 50\.0%/)
assert.match(summarizeCommandCode({}, 'zh'), /没有可显示的用量窗口/)

console.log('commandcode-test: PASS')
