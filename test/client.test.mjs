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
const dense = head.props.children[1].props.children
assert.equal(dense.props.className, 'gg-dense', 'collapsed header carries the dense reading')
assert.equal(dense.props.children, 'loading', 'empty reading says why')

// Expanded: the refresh control is an icon button that idles until a click.
fakeWindow.localStorage.getItem = () => '1'
const expanded = render({ wide: true, useSessions, t: (key) => key })
fakeWindow.localStorage.getItem = () => null
const expandedHead = expanded.props.children.find((child) => child?.props?.className === 'gg-head')
const refreshComponent = expandedHead.props.children[1].props.children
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
   return { percentOf, levelOf, toneOf, remaining, windowRows, gateOf, modeOf, money, compactMoney, balanceTone, mainViewId, humanize, observable, elapsedOf, compactLabel, denseNodes };`,
)(fakeReact, fakeWindow, makeElement, makeElement)

const {
  percentOf, levelOf, toneOf, windowRows, gateOf, modeOf, money, compactMoney, balanceTone, mainViewId, remaining,
  elapsedOf, compactLabel, denseNodes,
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

console.log('client-test: PASS')
