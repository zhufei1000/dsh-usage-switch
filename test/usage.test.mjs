// Host-side quota helpers: the shapes below are the real gateway response
// captured from GET https://opencode.ai/zen/go/v1/usage (2026-12-08), plus the
// edge cases the widget has to survive.
import { strict as assert } from 'node:assert'
import { humanizeWindow, normalizeUsage, summarizeUsage } from '../lib/usage.js'

const LIVE = {
  usage: {
    rolling: { status: 'ok', percent: 9, resetsAt: '2026-12-08T12:20:55.000Z' },
    weekly: { status: 'ok', percent: 24, resetsAt: '2026-12-14T00:00:00.000Z' },
    monthly: { status: 'ok', percent: 74, resetsAt: '2026-12-13T01:13:49.000Z' },
  },
}

const live = normalizeUsage(LIVE)
assert.deepEqual(live.windows.map((w) => w.key), ['rolling', 'weekly', 'monthly'], 'known order')
assert.deepEqual(live.windows.map((w) => w.percent), [9, 24, 74])
assert.equal(live.windows[2].resetsAt, '2026-12-13T01:13:49.000Z')

// A future tier that adds a window must still render, after the known ones.
const extra = normalizeUsage({ usage: { ...LIVE.usage, dailyBudget: { percent: 3, status: 'ok' } } })
assert.deepEqual(extra.windows.map((w) => w.key), ['rolling', 'weekly', 'monthly', 'dailyBudget'])
assert.equal(extra.windows[3].percent, 3)

// Percentages are clamped; unusable windows are dropped, not rendered as NaN.
const messy = normalizeUsage({ usage: { rolling: { percent: 140 }, weekly: { percent: 'x' }, monthly: { percent: 0 } } })
assert.deepEqual(messy.windows.map((w) => w.key), ['rolling', 'monthly'])
assert.equal(messy.windows[0].percent, 100)

// A non-ok status survives normalization (the widget prints it verbatim).
assert.equal(normalizeUsage({ usage: { rolling: { percent: 100, status: 'limited' } } }).windows[0].status, 'limited')

// Missing / malformed bodies must not throw.
assert.deepEqual(normalizeUsage(null).windows, [])
assert.deepEqual(normalizeUsage({}).windows, [])
assert.deepEqual(normalizeUsage({ usage: 'nope' }).windows, [])

assert.equal(humanizeWindow('dailyBudget'), 'daily budget')
assert.equal(humanizeWindow('step_budget'), 'step budget')

const zh = summarizeUsage(LIVE, 'zh')
assert.match(zh, /5h 9%/)
assert.match(zh, /周 24%/)
assert.match(zh, /月 74%/)
const en = summarizeUsage(LIVE, 'en')
assert.match(en, /5h 9%/)
assert.match(en, /wk 24%/)
assert.match(en, /mo 74%/)
assert.match(summarizeUsage({}, 'zh'), /没有可显示的用量窗口/)

// Sub-1% windows keep their real usage instead of rounding to 0%.
const TINY = {
  usage: {
    rolling: { percent: 0.3315, status: 'ok', resetsAt: null },
    weekly: { percent: 0, status: 'ok', resetsAt: null },
    monthly: { percent: 44.29, status: 'ok', resetsAt: null },
  },
}
const tinyZh = summarizeUsage(TINY, 'zh')
assert.match(tinyZh, /5h 0\.3%/)
assert.match(tinyZh, /周 0%/)
assert.match(tinyZh, /月 44%/)
const tinyEn = summarizeUsage(TINY, 'en')
assert.match(tinyEn, /5h 0\.3%/)
assert.match(tinyEn, /wk 0%/)
assert.match(tinyEn, /mo 44%/)
assert.match(summarizeUsage({ usage: { rolling: { percent: 0.01 } } }, 'zh'), /5h <0\.1%/)

console.log('usage-test: PASS')
