// Browser half: load the module-loader bundle with stubbed React, apply it to a
// fake Client context, render once, and check the pure helpers against the same
// gateway payload the host test uses.
import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const source = readFileSync(join(here, '..', 'client.js'), 'utf8')

// ── 1. evaluate the bundle ───────────────────────────────────────────────────
let definition
const fakeWindow = {
  __ModuleLoader__: { load: (value) => { definition = value } },
  localStorage: { getItem: () => null, setItem: () => {} },
}
new Function('window', 'document', source)(fakeWindow, undefined)
assert.ok(definition, 'bundle registered itself with the module loader')
assert.equal(definition.id, 'dsh-usage-switch')

const fakeReact = {
  useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
  useEffect: () => {},
  useMemo: (factory) => factory(),
}
const fakeRequire = (id) => {
  if (id === 'react') return fakeReact
  if (id === 'react/jsx-runtime') {
    const make = (type, props) => ({ type, props })
    return { jsx: make, jsxs: make, Fragment: 'Fragment' }
  }
  throw new Error(`unexpected require: ${id}`)
}

const plugin = definition.factory(fakeRequire)
assert.deepEqual(plugin.inject, ['slots', 'locale', 'sessions'])

// ── 2. apply to a fake Client context ───────────────────────────────────────
const face = {
  getSnapshot: () => ({ lastUsed: { provider: 'opencode-go' }, next: { provider: 'opencode-go' } }),
  subscribe: () => () => {},
}
const sessionsStub = {
  binding: () => ({ session: { projections: { faceOf: () => face } } }),
  list: {
    getSnapshot: () => ({ byId: { s1: { retainedBy: { mainView: 1 } } } }),
    subscribe: () => () => {},
  },
}
let localeNamespace = null
let appendedTo = null
let registration = null
let registeredComponent = null
let detailRegistration = null
let detailComponent = null
const ctx = {
  effect: (factory) => { factory() },
  get: (name) => (name === 'sessions' ? sessionsStub : undefined),
  locale: { register: (namespace) => { localeNamespace = namespace; return () => {} } },
  slots: {
    inject: (_key, callback) => { callback(); return () => {} },
    register: (declaration, component) => {
      if (declaration.name === 'sidebar.footer.action') {
        appendedTo = declaration.name
        registration = declaration
        registeredComponent = component
      }
      if (declaration.name === 'plugins.detail.section') {
        detailRegistration = declaration
        detailComponent = component
      }
      return () => {}
    },
  },
}
plugin.apply(ctx)

assert.equal(localeNamespace, 'dsh-usage-switch')
assert.equal(appendedTo, 'sidebar.footer.action')
assert.equal(registration.id, 'dsh-usage-switch')
assert.equal(registration.order, 20)
assert.equal(registration.locale, 'dsh-usage-switch')
assert.equal(detailRegistration.id, 'dsh-usage-switch:links', 'detail page gets its own contribution')
assert.equal(detailRegistration.order, 10)

// Cold start: the sidebar shell declares `sidebar.footer.action` only after the
// plugins load, so `slots.inject` hands us a callback that runs at declaration
// time rather than now.
{
  const pending = []
  let coldRegistration = null
  const coldPlugin = definition.factory(fakeRequire)
  coldPlugin.apply({
    ...ctx,
    slots: {
      inject: (key, callback) => { pending.push({ key, callback }); return () => {} },
      register: (declaration) => { coldRegistration = declaration; return () => {} },
    },
  })
  assert.equal(pending[0]?.key, 'sidebar.footer.action', 'waits on the footer seat declaration')
  assert.equal(pending[1]?.key, 'plugins.detail.section', 'waits on the detail-page section too')
  assert.equal(coldRegistration, null, 'waits for the seat declaration')
  pending[0].callback()
  assert.equal(coldRegistration?.id, 'dsh-usage-switch', 'registers once the seat exists')
}

// The registered component only binds the Client context; render the inner
// widget the way the slot renderer would.
/** Fully render function components until a host element comes out. */
const deepRender = (element) => (element !== null && element !== undefined && typeof element.type === 'function'
  ? deepRender(element.type(element.props))
  : element)
const render = (props) => deepRender(registeredComponent(props))
const useSessions = (selector) => selector({ byId: { s1: { retainedBy: { mainView: 1 } } } })

// Narrow rail render: route unknown in this stub, so showWhenUnknown decides.
const rail = render({ wide: false, useSessions, t: (key) => key })
assert.equal(rail.props.className, 'gg-rail')
assert.equal(rail.props.children, 'GO', 'rail shows the plain badge before data arrives')

const panel = render({ wide: true, useSessions, t: (key) => key })
assert.equal(panel.props.className, 'gg-root')
const panelChildren = panel.props.children
assert.equal(panelChildren[0].props.className, 'gg-rule gg-rule--l', 'left separator segment')
assert.equal(panelChildren[1].props.className, 'gg-rule gg-rule--r', 'right separator segment')
assert.equal(panelChildren[2].type.name, 'HandleBar', 'the whole rule is the toggle target')
const head = panelChildren.find((child) => child?.props?.className === 'gg-head')
assert.ok(head, 'header row rendered')
assert.equal(head.props.onClick, undefined, 'header itself is not a click target anymore')
// Collapsed header must still show the numbers: that is what the footer is for.
// (The head's right slot is [live-speed chip, dense text]; the chip stays
// empty until a request streams.)
const dense = head.props.children[1].props.children[1]
assert.equal(dense.props.className, 'gg-dense', 'collapsed header carries the dense reading')
assert.equal(dense.props.children, 'loading', 'empty reading says why')

// Expanded: the refresh control is an icon button that idles until a click.
fakeWindow.localStorage.getItem = () => '1'
const expanded = render({ wide: true, useSessions, t: (key) => key })
fakeWindow.localStorage.getItem = () => null
const expandedHead = expanded.props.children.find((child) => child?.props?.className === 'gg-head')
const refreshComponent = expandedHead.props.children[1].props.children[1]
assert.equal(refreshComponent.type.name, 'RefreshButton', 'refresh is the shared icon button')
const refresh = refreshComponent.type(refreshComponent.props)
assert.equal(refresh.type, 'button', 'refresh renders a button')
assert.equal(refresh.props.className, 'gg-refresh')
assert.equal(refresh.props['data-busy'], '0', 'idle before any manual refresh')
assert.equal(refresh.props['aria-busy'], 'false')
assert.equal(refresh.props.children.type, 'svg', 'refresh renders an icon, not text')
assert.equal(refresh.props.title, 'refresh', 'tooltip keeps the word')

// Detail page: badge links for our own bundle page, nothing for any other subject.
const detailSubject = {
  kind: 'bundle',
  pkg: { name: 'dsh-usage-switch', version: '1.1.6', installed: true, official: false, enabled: true, availability: 'installation', rows: [] },
}
const detail = deepRender(detailComponent({ subject: detailSubject, t: (key) => key }))
assert.equal(detail.type, 'section')
const detailChildren = detail.props.children
assert.equal(detailChildren[0].props.children, 'detail.links', 'section is titled')
const badges = detailChildren[1].props.children
assert.equal(badges.length, 4, 'four badges')
assert.equal(badges[0].props.href, 'https://www.npmjs.com/package/dsh-usage-switch')
assert.ok(badges[0].props.children.props.src.includes('img.shields.io/npm/dm/dsh-usage-switch'), 'downloads badge')
assert.equal(badges[1].props.href, 'https://github.com/zhufei1000/dsh-usage-switch/stargazers')
assert.ok(badges[1].props.children.props.src.includes('github/stars'), 'stars badge')
const plainLinks = detailChildren[2].props.children
assert.equal(plainLinks.length, 3)
assert.equal(plainLinks[0].props.href, 'https://www.npmjs.com/package/dsh-usage-switch')
assert.equal(plainLinks[1].props.href, 'https://github.com/zhufei1000/dsh-usage-switch')
assert.equal(plainLinks[2].props.href, 'https://awesome-dsh-plugin.com/p/zhufei1000/dsh-usage-switch/')
assert.equal(detailComponent({ subject: { kind: 'item', id: 'some-other' } }), null, 'other subjects render nothing')
assert.equal(detailComponent({}), null, 'no subject renders nothing')

// Fail closed: no Session route is observable, so nothing renders.
assert.equal(render({ wide: true, t: (key) => key }).props.className, 'gg-root', 'an empty main view still renders the gate fallback')
const blindCtx = { ...ctx, get: () => undefined }
const blindComponent = (() => {
  const plugins = definition.factory(fakeRequire)
  let component = null
  plugins.apply({
    ...blindCtx,
    slots: {
      inject: (_key, callback) => { callback(); return () => {} },
      register: (declaration, candidate) => {
        if (declaration.name === 'sidebar.footer.action') component = candidate
        return () => {}
      },
    },
  })
  return component
})()
const blindBound = blindComponent({ wide: true, useSessions, t: (key) => key })
const blind = typeof blindBound.type === 'function' ? blindBound.type(blindBound.props) : blindBound
assert.equal(blind, null, 'no sessions service hides')

// ── 3. pure helpers, sliced out of the shipped source ───────────────────────
const start = source.indexOf("\t\tconst LABELLED")
const end = source.indexOf('\t\t// ── view')
assert.ok(start > 0 && end > start, 'helper block found')
const makeElement = (type, props) => ({ type, props })
const helpers = new Function(
  'React',
  'window',
  'jsx',
  'jsxs',
  // the gate fallback and the JSX helpers live outside the sliced region
  `const FALLBACK_PROVIDERS = ['opencode-go'];
   const FALLBACK_DEEPSEEK = ['deepseek-account', 'deepseek'];
   const FALLBACK_COMMANDCODE = ['commandcode'];
   const BALANCE_LOW = 10;
   const BALANCE_MID = 50;
   ${source.slice(start, end)}
   return { percentOf, levelOf, toneOf, remaining, windowRows, gateOf, modeOf, money, compactMoney, balanceTone, mainViewId, humanize, observable, elapsedOf, compactLabel, percentText, denseNodes, summaryLine };`,
)(fakeReact, fakeWindow, makeElement, makeElement)

const {
  percentOf, levelOf, toneOf, windowRows, gateOf, modeOf, money, compactMoney, balanceTone, mainViewId, remaining,
  elapsedOf, compactLabel, percentText, denseNodes, summaryLine,
} = helpers

const GO = { provider: 'opencode-go', model: 'deepseek-v4.1-flash' }
const DEEPSEEK_ACCOUNT = { provider: 'deepseek-account', model: 'deepseek-flash' }
const ZAI = { provider: 'zai-coding-cn', model: 'glm-5.3' }
const GO_LIST = ['opencode-go']

// Gate matrix: the badge mode follows the Session's route.
const CONFIG = {
  providers: ['opencode-go'],
  deepseekProviders: ['deepseek-account', 'deepseek'],
  commandCodeProviders: ['commandcode'],
  showWhenUnknown: true,
}
const STRICT = { ...CONFIG, showWhenUnknown: false }
assert.equal(modeOf({ lastUsed: GO, next: GO }, CONFIG), 'go', 'GO route shows the quota')
assert.equal(modeOf({ lastUsed: GO, next: DEEPSEEK_ACCOUNT }, CONFIG), 'deepseek', 'direct route shows the balance')
assert.equal(modeOf({ lastUsed: GO, next: { provider: 'commandcode', model: 'x' } }, CONFIG), 'commandcode', 'Command Code route')
assert.equal(modeOf({ lastUsed: GO, next: null }, CONFIG), 'go', 'falls back to lastUsed')
assert.equal(modeOf({ lastUsed: null, next: ZAI }, CONFIG), 'hidden', 'foreign provider hides')
assert.equal(modeOf(undefined, CONFIG), 'go', 'unknown + showWhenUnknown')
assert.equal(modeOf(undefined, STRICT), 'hidden', 'unknown + strict')
assert.equal(modeOf(null, STRICT), 'hidden')
assert.equal(modeOf({ next: { provider: 'opencode-go-extra' } }, CONFIG), 'hidden', 'no prefix matching')
assert.equal(modeOf({ next: ZAI }, { ...CONFIG, providers: ['zai-coding-cn'] }), 'go', 'config list wins')

// Wallet formatting.
assert.equal(money(12.3, 'CNY'), '¥12.30')
assert.equal(money('12.345', 'USD'), '$12.35')
assert.equal(compactMoney(42.7, 'CNY'), '¥42.7')
assert.equal(compactMoney(1234, 'CNY'), '¥1.2k')
assert.equal(compactMoney('nope', 'USD'), '$')

// Balance tint: below 10 red, 10 up to 50 amber, 50 and above green.
assert.equal(balanceTone(0), 'var(--dsw-alias-state-error-primary)')
assert.equal(balanceTone(9.99), 'var(--dsw-alias-state-error-primary)')
assert.equal(balanceTone(-3), 'var(--dsw-alias-state-error-primary)', 'negative balance is red too')
assert.equal(balanceTone(10), 'var(--dsw-alias-state-warn-primary)')
assert.equal(balanceTone(49.99), 'var(--dsw-alias-state-warn-primary)')
assert.equal(balanceTone(50), 'var(--dsw-alias-state-success-primary)')
assert.equal(balanceTone(1000), 'var(--dsw-alias-state-success-primary)')
assert.equal(balanceTone(Number.NaN), undefined, 'unknown amount stays uncoloured')

// Window rows: known order, unknown keys kept, percentages clamped.
const payload = {
  usage: {
    weekly: { percent: 24, status: 'ok', resetsAt: '2026-12-14T00:00:00.000Z' },
    rolling: { percent: 9, status: 'ok', resetsAt: '2026-12-08T12:20:55.000Z' },
    monthly: { percent: 174, status: 'ok', resetsAt: '2026-12-13T01:13:49.000Z' },
    bonus: { percent: 3, status: 'limited' },
  },
}
const rows = windowRows(payload)
assert.deepEqual(rows.map((row) => row.key), ['rolling', 'weekly', 'monthly', 'bonus'])
assert.equal(rows[2].percent, 100, 'clamped')
assert.equal(rows[3].status, 'limited')
assert.deepEqual(windowRows(null), [])
assert.deepEqual(windowRows({ usage: { rolling: {} } }), [])

// Provider lists: host config, then the built-in fallbacks.
assert.deepEqual(
  gateOf({ providers: ['a'], deepseekProviders: ['b'], commandCodeProviders: ['c'], showWhenUnknown: false }),
  { providers: ['a'], deepseekProviders: ['b'], commandCodeProviders: ['c'], showWhenUnknown: false },
)
assert.deepEqual(gateOf(null), {
  providers: ['opencode-go'],
  deepseekProviders: ['deepseek-account', 'deepseek'],
  commandCodeProviders: ['commandcode'],
  showWhenUnknown: true,
})
assert.deepEqual(gateOf({ providers: [], deepseekProviders: [], commandCodeProviders: [] }).providers, ['opencode-go'])

// Main-view session detection mirrors the layout plugin's document title.
assert.equal(mainViewId({ byId: { a: { retainedBy: { mainView: 0 } }, b: { retainedBy: { mainView: 1 } } } }), 'b')
assert.equal(mainViewId({ byId: {} }), undefined)
assert.equal(mainViewId(undefined), undefined)

// Levels and countdown formatting.
assert.equal(levelOf(10), 'ok')
assert.equal(levelOf(70), 'warn')
assert.equal(levelOf(90), 'error')
assert.equal(percentOf({ percent: 42 }), 42)
assert.equal(percentOf({}), null)
const t = (key, args) => (args === undefined ? key : `${key}:${JSON.stringify(args)}`)
assert.equal(remaining('2000-01-01T00:00:00.000Z', t), 'time.soon')
assert.match(remaining(new Date(Date.now() + 90 * 60_000).toISOString(), t), /^time\.hours/)
assert.equal(toneOf(10), 'var(--dsw-alias-state-success-primary)')
assert.equal(toneOf(74), 'var(--dsw-alias-state-warn-primary)')
assert.equal(toneOf(95), 'var(--dsw-alias-state-error-primary)')

// Window clock: a 5 h window whose reset is 2 h away is 60 % spent; windows
// without a known length get no clock at all.
const resetIn2h = new Date(Date.now() + 2 * 3_600_000).toISOString()
const elapsed = elapsedOf(resetIn2h, 'rolling')
assert.ok(Math.abs(elapsed - 0.6) < 0.01, `expected ~0.6, got ${elapsed}`)
assert.equal(elapsedOf(null, 'rolling'), null)
assert.equal(elapsedOf(resetIn2h, 'bonus'), null, 'unknown window has no length')
assert.equal(elapsedOf('2000-01-01T00:00:00.000Z', 'rolling'), 1, 'clamped at the end')

// Collapsed-header labels.
assert.equal(compactLabel('rolling', (key) => key), 'compact.rolling')
assert.equal(compactLabel('bonusWindow', (key) => key), 'bonus window')

// Expanded row: the percentage shares the window-name line; the bar stack below
// holds only the quota bar and the window clock.
const rowStart = source.indexOf('\t\tfunction Row(')
const widgetStart = source.indexOf('\t\tfunction Widget(')
assert.ok(rowStart > 0 && widgetStart > rowStart, 'Row component found')
const Row = new Function(
  'React', 'window', 'jsx', 'jsxs',
  `const FALLBACK_PROVIDERS = ['opencode-go'];
   const FALLBACK_DEEPSEEK = ['deepseek-account', 'deepseek'];
   const FALLBACK_COMMANDCODE = ['commandcode'];
   const BALANCE_LOW = 10;
   const BALANCE_MID = 50;
   ${source.slice(start, end)}
   ${source.slice(rowStart, widgetStart)}
   return Row;`,
)(fakeReact, fakeWindow, makeElement, makeElement)

const rowEl = Row({ row: { key: 'rolling', percent: 30, status: 'ok', resetsAt: resetIn2h }, t })
assert.equal(rowEl.props.className, 'gg-row')
const [lineEl, pairEl] = rowEl.props.children
assert.equal(lineEl.props.className, 'gg-line')
const lineParts = lineEl.props.children
assert.equal(lineParts[0].type, 'b', 'window name on the line')
assert.equal(lineParts[1].props.className, 'gg-value', 'percentage on the same line')
assert.equal(lineParts[1].props.children, '30%')
const stack = pairEl.props.children[0]
assert.equal(stack.props.className, 'gg-stack')
assert.deepEqual(stack.props.children.map((child) => child?.props?.className), ['gg-quota', 'gg-clock'],
  'bar stack no longer carries the percentage')

// An exhausted window reports `rate-limited`; the countdown slot says so in the
// UI language instead of echoing the protocol word.
const limited = Row({ row: { key: 'weekly', percent: 100, status: 'rate-limited', resetsAt: resetIn2h }, t })
assert.equal(limited.props.children[1].props.children[1].props.children, 'status.limited')

// Collapsed line: every window's number carries its bar's tone.
const collapsedNodes = denseNodes(rows, t)
assert.equal(collapsedNodes.length, rows.length * 2 - 1, 'pairs separated by dots')
for (let i = 0; i < rows.length; i += 1) {
  const pair = collapsedNodes[i * 2]
  assert.equal(pair.props.className, 'gg-dense-pair')
  const label = pair.props.children[0]
  const pct = pair.props.children[1]
  assert.equal(label.props.className, 'gg-dense-label')
  assert.equal(pct.props.className, 'gg-dense-pct')
  assert.equal(pct.props.style.color, toneOf(rows[i].percent), `tone of ${rows[i].percent}%`)
}
assert.equal(collapsedNodes[1].props.className, 'gg-sep')

// The footer must not light up as one block: no panel-wide hover rule.
assert.ok(!source.includes('.gg-root:hover'), 'no panel-wide hover')

// Collapsed while streaming: bare percentages (names become tooltips) plus the
// live speed, so the one-line reading keeps every number.
const bareNodes = denseNodes(rows, t, true)
assert.equal(bareNodes.length, rows.length * 2 - 1, 'still dot-separated')
assert.equal(bareNodes[0].props.className, 'gg-dense-pct')
assert.match(bareNodes[0].props.title, /window\.rolling 9%/, 'tooltip carries the window name')
assert.equal(bareNodes[1].props.className, 'gg-sep')
assert.equal(bareNodes[0].props.children, '9%')

// Sub-1% usage is real usage: it must not be rounded down to a bare 0%.
assert.equal(percentText(0), '0%')
assert.equal(percentText(-1), '0%')
assert.equal(percentText(0.04), '<0.1%')
assert.equal(percentText(0.3315), '0.3%')
assert.equal(percentText(0.994), '1.0%')
assert.equal(percentText(1), '1%')
assert.equal(percentText(44.29), '44%')
assert.equal(percentText(100), '100%')
assert.equal(percentText(120), '100%')
assert.equal(
  denseNodes([{ key: 'rolling', percent: 0.3315, status: 'ok', resetsAt: null }], t, true)[0].props.children,
  '0.3%',
  'compact line keeps a real fractional reading',
)

// The expanded footer is shared by Command Code and OpenCode GO.
assert.equal(
  summaryLine({ plan: 'GO', summary: { used: 32.96, cap: 69.86, requests: 9879 } }, t),
  'GO · summary.money:{"used":"$32.96","cap":"$69.86"} · summary.requests:{"n":9879}',
)
assert.equal(summaryLine({ usage: {} }, t), '', 'no summary means no footer')

const quotaStart = source.indexOf('\t\tfunction QuotaPanel(')
const quotaWidgetStart = source.indexOf('\t\tfunction Widget(')
assert.ok(quotaStart > 0 && quotaWidgetStart > quotaStart, 'QuotaPanel source found')
const QuotaPanel = new Function(
  'React', 'jsx', 'jsxs', 'windowRows', 'denseNodes', 'Row', 'RefreshButton', 'HandleBar', 'toneOf', 'speedText', 'speedTitle',
  `${source.slice(quotaStart, quotaWidgetStart)}
   return QuotaPanel;`,
)(fakeReact, makeElement, makeElement, windowRows, denseNodes, () => null, () => null, () => null, toneOf,
  (tps) => {
    const value = Number(tps)
    if (!Number.isFinite(value) || value <= 0) return '0'
    return value >= 10 ? String(Math.round(value)) : value.toFixed(1)
  },
  () => 'speed.title')

const streamingPanel = QuotaPanel({
  t,
  name: 'Command Code',
  short: 'CC',
  payload: { usage: { rolling: { percent: 2 }, weekly: { percent: 22 }, monthly: { percent: 19 } } },
  failure: null,
  busy: false,
  open: false,
  onToggle: () => {},
  onRefresh: () => {},
  wide: true,
  footer: null,
  speed: { tps: 42.4, exact: true },
})
const streamingHead = streamingPanel.props.children.find((child) => child?.props?.className === 'gg-head')
const streamingDense = streamingHead.props.children[1].props.children[1]
assert.equal(streamingDense.props.className, 'gg-dense')
const streamingNodes = streamingDense.props.children
assert.ok(Array.isArray(streamingNodes), 'dense line becomes a node list')
assert.equal(streamingNodes.at(-1).props.className, 'gg-speed', 'speed is the last token on the line')
assert.equal(streamingNodes.at(-1).props.children, 'speed.label:{"tps":"42"}')
assert.ok(!streamingNodes.some((node) => node?.props?.className === 'gg-dense-pair'), 'labels give way to speed')
assert.equal(
  streamingNodes.filter((node) => node?.props?.className === 'gg-dense-pct').length,
  3,
  'all three percentages stay on the line',
)
assert.equal(streamingNodes.at(-1).props.title, 'speed.title', 'chip tooltip explains instantaneous speed')
// A zero reading is still rendered: 0 must read as 0, never as a stale average.
const zeroPanel = QuotaPanel({
  t, name: 'Command Code', short: 'CC',
  payload: { usage: { rolling: { percent: 2 }, weekly: { percent: 22 }, monthly: { percent: 19 } } },
  failure: null, busy: false, open: false, onToggle: () => {}, onRefresh: () => {}, wide: true, footer: null,
  speed: { tps: 0 },
})
const zeroNodes = zeroPanel.props.children.find((child) => child?.props?.className === 'gg-head')
  .props.children[1].props.children[1].props.children
assert.equal(zeroNodes.at(-1).props.className, 'gg-speed gg-speed--idle', 'zero is shown, muted')
assert.equal(zeroNodes.at(-1).props.children, 'speed.label:{"tps":"0"}')
// OpenCode GO goes through the same formatting: tiny real usage stays visible.
const goPanel = QuotaPanel({
  t, name: 'OpenCode GO', short: 'GO',
  payload: {
    usage: {
      rolling: { percent: 0.3315, status: 'ok', resetsAt: null },
      weekly: { percent: 0.02, status: 'ok', resetsAt: null },
      monthly: { percent: 44.29, status: 'ok', resetsAt: null },
    },
  },
  failure: null, busy: false, open: false, onToggle: () => {}, onRefresh: () => {}, wide: true, footer: null,
  speed: { tps: 0 },
})
const goDense = goPanel.props.children.find((child) => child?.props?.className === 'gg-head')
  .props.children[1].props.children[1]
assert.deepEqual(
  goDense.props.children.filter((node) => node?.props?.className === 'gg-dense-pct').map((node) => node.props.children),
  ['0.3%', '<0.1%', '44%'],
  'GO compact line never rounds real usage to 0%',
)
// Idle collapsed panels keep the labeled pairs.
const idleDense = QuotaPanel({
  t, name: 'Command Code', short: 'CC',
  payload: { usage: { rolling: { percent: 2 }, weekly: { percent: 22 }, monthly: { percent: 19 } } },
  failure: null, busy: false, open: false, onToggle: () => {}, onRefresh: () => {}, wide: true, footer: null,
}).props.children.find((child) => child?.props?.className === 'gg-head').props.children[1].props.children[1]
assert.ok(idleDense.props.children.some((node) => node?.props?.className === 'gg-dense-pair'), 'labels return when idle')

// ── instantaneous speed ─────────────────────────────────────────────────────
// The widget reads the Session's client event window, whose transient rows
// carry the model chunks before `assistant/message` settles them. Only tokens
// that arrived inside the trailing window count, so pauses read 0 instead of
// being smoothed into an average.
const speedStart = source.indexOf('\t\tfunction tokenWeight(')
const gateStart = source.indexOf('\t\t/**\n\t\t * Read the gate lists')
assert.ok(speedStart > 0 && gateStart > speedStart, 'speed helpers found')
const { instantSpeed, speedText } = new Function(
  'React', 'window', 'jsx', 'jsxs',
  `const SPEED_WINDOW_MS = 1000;
   ${source.slice(speedStart, gateStart)}
   return { instantSpeed, speedText };`,
)(fakeReact, fakeWindow, makeElement, makeElement)

const chunkEntry = (attemptId, time, chunk) => ({
  type: 'transient',
  event: { type: 'assistant/live-chunk', seq: time, time, data: { attemptId, turn: 1, step: 1, chunk } },
})
const text = (attemptId, time, value) => chunkEntry(attemptId, time, { type: 'text-delta', index: 0, text: value })
const durable = { type: 'event', event: { type: 'assistant/message', seq: 9, time: 9, data: {} } }

// 12 ASCII characters ≈ 3 tokens; every chunk is inside the 1 s window.
assert.equal(instantSpeed([
  text('a1', 0, 'abcd'),
  text('a1', 500, 'efgh'),
  text('a1', 1000, 'ijkl'),
], 1000).tps, 3, 'three tokens in the last second')

// The same stream read 1.6 s later is silent: no old average survives.
assert.equal(instantSpeed([
  text('a1', 0, 'abcd'),
  text('a1', 500, 'efgh'),
  text('a1', 1000, 'ijkl'),
], 2600).tps, 0, 'no tokens inside the window → 0')

// A pause mid-answer is 0 as well: tokens at 0–500 ms, read at 2 s.
assert.equal(instantSpeed([text('a2', 0, 'abcd'), text('a2', 500, 'efgh')], 2000).tps, 0,
  'a stalled stream reads 0')

// CJK is denser: 15 characters ≈ 10 tokens over the second.
assert.equal(instantSpeed([
  chunkEntry('a3', 0, { type: 'reasoning-delta', index: 0, text: '一'.repeat(15) }),
], 1000).tps, 10)

// Provider usage rescales the character estimate (3 estimated → 6 exact).
assert.equal(instantSpeed([
  text('b1', 0, 'abcd'), text('b1', 500, 'efgh'), text('b1', 900, 'ijkl'),
  chunkEntry('b1', 900, { type: 'usage', usage: { outputTokens: 6 } }),
], 1000).tps, 6, 'usage total rescales the window without counting itself')

// Tool arguments are output tokens too.
assert.equal(instantSpeed([
  chunkEntry('c1', 0, { type: 'tool-call-delta', index: 0, id: 'x', name: 'read', argumentsDelta: '' }),
  chunkEntry('c1', 0, { type: 'tool-call-delta', index: 0, id: 'x', argumentsDelta: 'x'.repeat(32) }),
], 1000).tps, 8)

// Only the newest attempt is measured.
assert.equal(instantSpeed([
  text('old', 0, 'x'.repeat(4000)),
  text('new', 0, 'abcd'),
  text('new', 500, 'efgh'),
], 500).tps, 4)

// A stream younger than the window reports over its own age: 8 ASCII chars
// (2 tokens) in 0.5 s is 4 tok/s, not 2 tok/s over a full second.
assert.equal(instantSpeed([text('d1', 500, 'abcdefgh')], 1000).tps, 4,
  'young stream divides by its own age')

// No live attempt, no tokens: zero.
assert.equal(instantSpeed([], 1000).tps, 0)
assert.equal(instantSpeed([durable], 1000).tps, 0, 'settled history is not live')
assert.equal(instantSpeed([chunkEntry('e1', 0, { type: 'finish', reason: 'stop' })], 1000).tps, 0,
  'finish chunks produce no tokens')

// Display rounding.
assert.equal(speedText(42.4), '42')
assert.equal(speedText(9.94), '9.9')
assert.equal(speedText(0), '0')
assert.ok(source.includes("'speed.title'"), 'tooltip explains the window')
assert.ok(!source.includes('speed.last'), 'no last-answer average remains')

console.log('client-test: PASS')
