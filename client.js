// dsh-usage-switch — browser half.
//
// Module-loader bundle: the DSH client scans `dsh.client` in package.json,
// serves this file from the plugin routes, and evaluates it inside the page.
// Only shell-externalized modules may be required (react, react/jsx-runtime).
//
// One seat at the sidebar foot, three vendors, selected by the model route of
// the Session shown in the main view:
//
//   opencode-go          → OpenCode GO quota panel (5h / weekly / monthly)
//   commandcode          → Command Code quota panel (same windows, USD summary)
//   deepseek-account/…   → one line with the DeepSeek account balance
//   anything else        → nothing renders and nothing is polled
//
// All numbers come from the host half through same-origin routes; no key is
// visible here.
window.__ModuleLoader__.load({
	id: 'dsh-usage-switch',
	factory(require) {
		const React = require('react');
		const { jsx, jsxs } = require('react/jsx-runtime');

		const NS = 'dsh-usage-switch';
		const PACKAGE_NAME = 'dsh-usage-switch';
		const NPM_URL = 'https://www.npmjs.com/package/dsh-usage-switch';
		const REPO_URL = 'https://github.com/zhufei1000/dsh-usage-switch';
		const CATALOG_URL = 'https://awesome-dsh-plugin.com/p/zhufei1000/dsh-usage-switch/';
		const CONFIG_ENDPOINT = '/usage-switch/config';
		const GO_ENDPOINT = '/usage-switch/go';
		const CC_ENDPOINT = '/usage-switch/commandcode';
		const BALANCE_ENDPOINT = '/usage-switch/deepseek';
		const OPEN_KEY = 'dsh-usage-switch:expanded';
		const POLL_MS = 60_000;
		/** The live chunk window moves per token; 400 ms is smooth without rerendering per chunk. */
		const SPEED_POLL_MS = 400;
		/** Instantaneous speed counts only tokens that arrived inside this trailing window. */
		const SPEED_WINDOW_MS = 1000;
		const FALLBACK_PROVIDERS = ['opencode-go'];
		const FALLBACK_DEEPSEEK = ['deepseek-account', 'deepseek'];
		const FALLBACK_COMMANDCODE = ['commandcode'];

		/** Amount thresholds that tint the balance: below 10 red, below 50 amber, else green. */
		const BALANCE_LOW = 10;
		const BALANCE_MID = 50;

		// ── strings ───────────────────────────────────────────────────────────
		const zh = {
			'detail.links': '链接',
			'detail.npm': 'npm 包页面',
			'detail.repo': 'GitHub 仓库',
			'detail.catalog': '社区目录条目',
			'title.go': 'OpenCode GO',
			'title.commandcode': 'Command Code',
			'window.rolling': '滚动窗口 (5h)',
			'window.weekly': '周窗口',
			'window.monthly': '月窗口',
			'compact.rolling': '五小时',
			'compact.weekly': '周',
			'compact.monthly': '月',
			'refresh': '刷新',
			'loading': '加载中…',
			'empty': '暂无用量数据',
			'expand.title': '点击展开用量面板',
			'collapse.title': '点击收起用量面板',
			'time.soon': '即将重置',
			'time.minutes': '{n}分',
			'time.hours': '{n}小时{m}分',
			'time.days': '{n}天{m}小时',
			'time.title': '本窗口时间进度：已流逝 {pct}%',
			'status.limited': '已用尽',
			'status.exhausted': '已用完',
			'status.other': '{status}',
			'balance.name': 'DeepSeek',
			'balance.label': '余额',
			'balance.title': 'DeepSeek 余额 {amount}',
			'balance.bonus': '赠送 {amount}',
			'balance.unknown': '—',
			'rail.deepseek': 'DS',
			'rail.title': '{name} 月用量 {pct}',
			'rail.plain': '{name}',
			'summary.money': '{used} / {cap}',
			'summary.requests': '{n} 次请求',
			'speed.label': '{tps} tok/s',
			'speed.title': '瞬时速度：最近 1 秒生成的 token 数（{tps} tok/s，流式阶段按字符估算）',
		};
		const en = {
			'detail.links': 'Links',
			'detail.npm': 'npm package',
			'detail.repo': 'GitHub repository',
			'detail.catalog': 'Community catalog entry',
			'title.go': 'OpenCode GO',
			'title.commandcode': 'Command Code',
			'window.rolling': 'Rolling (5h)',
			'window.weekly': 'Weekly',
			'window.monthly': 'Monthly',
			'compact.rolling': '5h',
			'compact.weekly': 'Wk',
			'compact.monthly': 'Mo',
			'refresh': 'Refresh',
			'loading': 'Loading…',
			'empty': 'No usage data',
			'expand.title': 'Click to expand usage',
			'collapse.title': 'Click to collapse usage',
			'time.soon': 'resets soon',
			'time.minutes': '{n}m',
			'time.hours': '{n}h{m}m',
			'time.days': '{n}d{m}h',
			'time.title': 'Window time: {pct}% elapsed',
			'status.limited': 'Rate limited',
			'status.exhausted': 'used up',
			'status.other': '{status}',
			'balance.name': 'DeepSeek',
			'balance.label': 'Balance',
			'balance.title': 'DeepSeek balance {amount}',
			'balance.bonus': 'bonus {amount}',
			'balance.unknown': '—',
			'rail.deepseek': 'DS',
			'rail.title': '{name} monthly {pct}',
			'rail.plain': '{name}',
			'summary.money': '{used} / {cap}',
			'summary.requests': '{n} requests',
			'speed.label': '{tps} tok/s',
			'speed.title': 'Instantaneous speed: tokens generated in the last second ({tps} tok/s, estimated from characters while streaming)',
		};

		// ── stylesheet (injected once; replaced on a module re-evaluation) ─────
		const CSS_ID = 'dsh-usage-switch/widget.css';
		if (typeof document !== 'undefined') {
			const previous = document.querySelector(`style[data-plugin-css="${CSS_ID}"]`);
			if (previous !== null) previous.remove();
			const style = document.createElement('style');
			style.dataset.plugin = 'dsh-usage-switch';
			style.dataset.pluginCss = CSS_ID;
			style.textContent = [
				// The separator is two segments with the handle button spanning the
				// whole line: the entire rule is the expand/collapse target.
				'.gg-root{position:relative;box-sizing:border-box;width:100%;min-width:0;display:flex;flex-direction:column;gap:4px;padding:12px 6px 4px;color:var(--dsw-alias-label-primary)}',
				'.gg-rule{position:absolute;top:6px;height:1px;width:calc(50% - 12px);background:var(--dsw-alias-border-l2);pointer-events:none}',
				'.gg-rule--l{left:0}',
				'.gg-rule--r{right:0}',
				'.gg-handle-bar{position:absolute;top:-1px;left:0;z-index:2;box-sizing:border-box;width:100%;height:14px;display:flex;align-items:center;justify-content:center;padding:0;border:0;appearance:none;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;line-height:1;cursor:pointer}',
				'.gg-handle-bar:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
				'.gg-handle-bar:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-1px;border-radius:4px}',
				'.gg-head{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600;line-height:18px;user-select:none}',
				'.gg-head-right{display:flex;align-items:center;justify-content:flex-end;gap:6px;min-width:0}',
				'.gg-speed{flex:0 0 auto;font-size:10px;line-height:14px;font-weight:500;font-variant-numeric:tabular-nums;color:var(--dsw-alias-label-secondary);white-space:nowrap;cursor:default}',
				'.gg-speed--idle{color:var(--dsw-alias-label-tertiary)}',
				'.gg-dense{display:inline-flex;align-items:center;gap:4px;min-width:0;overflow:hidden;white-space:nowrap;font-size:10px;line-height:14px;font-variant-numeric:tabular-nums}',
				'.gg-dense-pair{display:inline-flex;align-items:center;gap:3px}',
				'.gg-dense-label{color:var(--dsw-alias-label-secondary)}',
				'.gg-dense-pct{font-weight:600}',
				'.gg-sep{color:var(--dsw-alias-label-tertiary)}',
				'.gg-refresh{display:inline-flex;align-items:center;justify-content:center;width:18px;height:18px;cursor:pointer;border:0;border-radius:4px;background:none;padding:0;color:var(--dsw-alias-label-secondary);line-height:1}',
				'.gg-refresh:hover{color:var(--dsw-alias-label-primary);background:var(--dsw-alias-interactive-bg-hover)}',
				'.gg-refresh:active{background:var(--dsw-alias-interactive-bg-active, var(--dsw-alias-interactive-bg-hover))}',
				'.gg-refresh[data-busy="1"] svg{animation:gg-spin .9s linear infinite}',
				'@keyframes gg-spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}',
				'.gg-row{display:flex;flex-direction:column;gap:3px;min-width:0}',
				'.gg-line{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:center;gap:8px;font-size:11px;line-height:15px;color:var(--dsw-alias-label-secondary)}',
				'.gg-line b{justify-self:start;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:500;color:var(--dsw-alias-label-primary)}',
				'.gg-value{justify-self:center;font-size:11px;line-height:15px;font-weight:500;color:var(--dsw-alias-label-primary);font-variant-numeric:tabular-nums}',
				'.gg-pair{display:flex;align-items:center;gap:6px;min-width:0}',
				'.gg-stack{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}',
				'.gg-quota{box-sizing:border-box;flex:none;height:5px;border-radius:3px;background:var(--dsw-alias-border-l2);overflow:hidden}',
				'.gg-quota-fill{height:100%;border-radius:3px;transition:width .4s ease}',
				'.gg-clock{box-sizing:border-box;flex:none;display:flex;width:100%;height:5px;border-radius:3px;overflow:hidden;background:var(--dsw-alias-border-l2)}',
				'.gg-clock-past{height:100%;flex:none;background:var(--dsw-alias-border-l2);border-radius:3px;transition:width .4s ease}',
				'.gg-clock-left{height:100%;flex:1 1 auto;min-width:0;background:var(--dsw-static-deepseek-450, #5686fe);border-radius:3px;transition:width .4s ease}',
				'.gg-countdown{flex:none;white-space:nowrap;font-size:10px;line-height:14px;color:var(--dsw-alias-label-secondary)}',
				'.gg-note{font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
				'.gg-summary{font-size:10px;line-height:14px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
				'.gg-rail{box-sizing:border-box;width:36px;height:36px;display:flex;align-items:center;justify-content:center;border-radius:8px;font-size:10px;font-weight:700;color:var(--dsw-alias-label-primary);cursor:default}',
				'.gg-rail:hover{background:var(--dsw-alias-interactive-bg-hover)}',
				'.gg-rail-money{font-size:9px;letter-spacing:-.02em;font-variant-numeric:tabular-nums}',
				'.gg-balance{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;gap:8px;width:100%;min-width:0;padding:4px 6px;font-size:11px;line-height:16px}',
				'.gg-balance-name{color:var(--dsw-alias-label-primary);font-weight:600;white-space:nowrap}',
				'.gg-balance-right{display:flex;align-items:center;gap:6px;min-width:0}',
				'.gg-balance-label{color:var(--dsw-alias-label-secondary);font-size:10px;white-space:nowrap}',
				'.gg-balance-value{color:var(--dsw-alias-label-primary);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
				'@media (prefers-reduced-motion:reduce){.gg-quota-fill,.gg-clock-past,.gg-clock-left{transition:none}.gg-refresh[data-busy="1"] svg{animation:none}}',
			].join('');
			document.head.appendChild(style);
		}

		// ── data helpers ──────────────────────────────────────────────────────
		/** Window keys the widget can name; anything else is humanized. */
		const LABELLED = ['rolling', 'weekly', 'monthly'];

		/**
		 * Window lengths for the clock half of each row. The gateway reports only
		 * the reset instant, so the length comes from the plan itself: 5 h rolling,
		 * 7 d weekly, ~30 d monthly.
		 */
		const WINDOW_MS = { rolling: 5 * 3_600_000, weekly: 7 * 86_400_000, monthly: 30 * 86_400_000 };

		/** `stepBudget` → `step budget`. */
		function humanize(key) {
			return String(key)
				.replace(/[_-]+/g, ' ')
				.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
				.trim()
				.toLowerCase();
		}

		/** Usage percentage of one window, clamped, or null when it is not a number. */
		function percentOf(window) {
			return window !== null && window !== undefined && typeof window.percent === 'number'
				? Math.max(0, Math.min(100, window.percent))
				: null;
		}

		/** Quota pressure of one percentage: drives the bar colour. */
		function levelOf(percent) {
			return percent >= 90 ? 'error' : percent >= 70 ? 'warn' : 'ok';
		}

		/** Theme token for one quota pressure. */
		function toneOf(percent) {
			const level = levelOf(percent);
			return `var(--dsw-alias-state-${level === 'ok' ? 'success' : level}-primary)`;
		}

		/** Fraction of the window already spent, or null when the length is unknown. */
		function elapsedOf(resetsAt, key) {
			const span = WINDOW_MS[key];
			const reset = typeof resetsAt === 'string' ? Date.parse(resetsAt) : Number.NaN;
			if (span === undefined || !Number.isFinite(reset)) return null;
			return Math.max(0, Math.min(1, (span - (reset - Date.now())) / span));
		}

		/** Human "time left" until a reset instant. */
		function remaining(iso, t) {
			const target = typeof iso === 'string' ? Date.parse(iso) : Number.NaN;
			if (!Number.isFinite(target)) return '';
			const left = target - Date.now();
			if (left <= 0) return t('time.soon');
			const minutes = Math.floor(left / 60_000);
			if (minutes < 60) return t('time.minutes', { n: minutes });
			const hours = Math.floor(minutes / 60);
			if (hours < 24) return t('time.hours', { n: hours, m: minutes % 60 });
			return t('time.days', { n: Math.floor(hours / 24), m: hours % 24 });
		}

		/** Persisted expanded state, per browser. */
		function readOpen() {
			try {
				return window.localStorage.getItem(OPEN_KEY) === '1';
			} catch {
				return false;
			}
		}

		function writeOpen(open) {
			try {
				window.localStorage.setItem(OPEN_KEY, open ? '1' : '0');
			} catch {
				// private mode: keep the in-memory state only
			}
		}

		/** Rows of the usage payload: known windows first, then any extra key. */
		function windowRows(payload) {
			const usage = payload && typeof payload === 'object' ? payload.usage : undefined;
			if (!usage || typeof usage !== 'object') return [];
			const keys = [
				...LABELLED.filter((key) => key in usage),
				...Object.keys(usage).filter((key) => !LABELLED.includes(key)),
			];
			const rows = [];
			for (const key of keys) {
				const percent = percentOf(usage[key]);
				if (percent === null) continue;
				rows.push({
					key,
					percent,
					status: typeof usage[key]?.status === 'string' ? usage[key].status : 'ok',
					resetsAt: typeof usage[key]?.resetsAt === 'string' ? usage[key].resetsAt : null,
				});
			}
			return rows;
		}

		/** Compact label used by the collapsed line. */
		function compactLabel(key, t) {
			return LABELLED.includes(key) ? t(`compact.${key}`) : humanize(key);
		}

		/**
		 * Percent text that never rounds real usage down to "0%".
		 * Non-zero values below 1% keep one decimal (or read "<0.1%").
		 */
		function percentText(percent) {
			const value = Number(percent);
			if (!Number.isFinite(value) || value <= 0) return '0%';
			if (value >= 100) return '100%';
			if (value < 1) return value < 0.05 ? '<0.1%' : `${value.toFixed(1)}%`;
			return `${Math.round(value)}%`;
		}

		/** Collapsed line: `label percent` per window, tinted like its bar. */
		function denseNodes(rows, t, bare) {
			const out = [];
			for (const row of rows) {
				if (out.length > 0) out.push(jsx('span', { className: 'gg-sep', children: '·' }, `sep-${row.key}`));
				if (bare === true) {
					// Collapsed while a response streams: percentages only, with the
					// window name in the tooltip, so the live speed fits on the line.
					out.push(jsx('span', {
						className: 'gg-dense-pct',
						title: `${LABELLED.includes(row.key) ? t(`window.${row.key}`) : humanize(row.key)} ${percentText(row.percent)}`,
						style: { color: toneOf(row.percent) },
						children: percentText(row.percent),
					}, row.key));
					continue;
				}
				out.push(jsxs('span', {
					className: 'gg-dense-pair',
					children: [
						jsx('span', { className: 'gg-dense-label', children: compactLabel(row.key, t) }),
						jsx('span', {
							className: 'gg-dense-pct',
							style: { color: toneOf(row.percent) },
							children: percentText(row.percent),
						}),
					],
				}, row.key));
			}
			return out;
		}

		/** Normalized gate lists; the host config wins when present. */
		function gateOf(gate) {
			const ids = (value, fallback) => (Array.isArray(value) && value.length > 0
				? value.filter((id) => typeof id === 'string' && id.length > 0)
				: fallback);
			return {
				providers: ids(gate?.providers, FALLBACK_PROVIDERS),
				deepseekProviders: ids(gate?.deepseekProviders, FALLBACK_DEEPSEEK),
				commandCodeProviders: ids(gate?.commandCodeProviders, FALLBACK_COMMANDCODE),
				showWhenUnknown: gate?.showWhenUnknown !== false,
			};
		}

		/**
		 * Which badge this Session's route asks for.
		 * @returns {'go'|'commandcode'|'deepseek'|'hidden'} mode.
		 */
		function modeOf(route, config) {
			const chosen = route !== null && route !== undefined ? (route.next ?? route.lastUsed ?? null) : null;
			const provider = chosen !== null && typeof chosen === 'object' ? chosen.provider : undefined;
			if (typeof provider !== 'string' || provider.length === 0) return config.showWhenUnknown ? 'go' : 'hidden';
			if (config.providers.includes(provider)) return 'go';
			if (config.commandCodeProviders.includes(provider)) return 'commandcode';
			if (config.deepseekProviders.includes(provider)) return 'deepseek';
			return 'hidden';
		}

		/** Currency symbol of one wallet. */
		function symbolOf(currency) {
			return currency === 'USD' ? '$' : '¥';
		}

		/** `¥12.34` / `$12.34`. */
		function money(amount, currency) {
			return `${symbolOf(currency)}${Number(amount).toFixed(2)}`;
		}

		/** Short form for the 36 px rail: `¥3.6`, `¥42`, `¥1.2k`. */
		function compactMoney(amount, currency) {
			const value = Number(amount);
			const symbol = symbolOf(currency);
			if (!Number.isFinite(value)) return symbol;
			if (value >= 1000) return `${symbol}${(value / 1000).toFixed(1)}k`;
			if (value >= 100) return `${symbol}${Math.round(value)}`;
			return `${symbol}${value.toFixed(1)}`;
		}

		/** Colour of a wallet balance: below 10 red, below 50 amber, else green. */
		function balanceTone(amount) {
			const value = Number(amount);
			if (!Number.isFinite(value)) return undefined;
			if (value < BALANCE_LOW) return 'var(--dsw-alias-state-error-primary)';
			if (value < BALANCE_MID) return 'var(--dsw-alias-state-warn-primary)';
			return 'var(--dsw-alias-state-success-primary)';
		}

		/** One-line money summary for Command Code's expanded panel. */
		function summaryLine(payload, t) {
			const summary = payload?.summary;
			if (summary === null || summary === undefined || typeof summary !== 'object') return '';
			const parts = [];
			if (typeof summary.used === 'number' && typeof summary.cap === 'number' && summary.cap > 0) {
				parts.push(t('summary.money', {
					used: `$${Number(summary.used).toFixed(2)}`,
					cap: `$${Number(summary.cap).toFixed(2)}`,
				}));
			}
			if (typeof summary.requests === 'number' && summary.requests > 0) {
				parts.push(t('summary.requests', { n: summary.requests }));
			}
			const plan = typeof payload?.plan === 'string' && payload.plan.length > 0
				? payload.plan.replace(/^individual-/, '').toUpperCase()
				: null;
			if (plan !== null) parts.unshift(plan);
			return parts.join(' · ');
		}

		/** The Session the main view shows — the one being chatted in. */
		function mainViewId(list) {
			const byId = list?.byId;
			if (!byId || typeof byId !== 'object') return undefined;
			for (const id of Object.keys(byId)) {
				if ((byId[id]?.retainedBy?.mainView ?? 0) > 0) return id;
			}
			return undefined;
		}

		/** The client `sessions` service: the context lookup first, the injected property second. */
		function sessionsOf(ctx) {
			try {
				const viaLookup = typeof ctx?.get === 'function' ? ctx.get('sessions') : undefined;
				return viaLookup ?? ctx?.sessions;
			} catch {
				return ctx?.sessions;
			}
		}

		/** Whether this build actually exposes the Session's model route. */
		function observable(ctx) {
			return sessionsOf(ctx) !== undefined;
		}

		/**
		 * The Session the main view shows, read from the client session list.
		 * 0.3 dropped the `useSessions` slot prop, so the list is the only
		 * observable source of `retainedBy.mainView`.
		 */
		function useMainSessionId(ctx) {
			const [id, setId] = React.useState(undefined);
			React.useEffect(() => {
				const sessions = sessionsOf(ctx);
				const list = sessions?.list;
				if (!list || typeof list.getSnapshot !== 'function') {
					setId(undefined);
					return undefined;
				}
				const pick = () => mainViewId(list.getSnapshot());
				setId(pick());
				return typeof list.subscribe === 'function' ? list.subscribe(() => setId(pick())) : undefined;
			}, [ctx]);
			return id;
		}

		/**
		 * Subscribe to the model route of one Session. Absence (unknown Session,
		 * missing projection, no `sessions` service) yields `undefined`.
		 */
		function useRoute(ctx, sessionId) {
			const [route, setRoute] = React.useState(undefined);
			React.useEffect(() => {
				if (!sessionId) {
					setRoute(undefined);
					return undefined;
				}
				let face = null;
				try {
					const sessions = sessionsOf(ctx);
					const binding = sessions?.binding?.(sessionId);
					face = binding?.session?.projections?.faceOf?.('modelSelection') ?? null;
				} catch {
					face = null;
				}
				if (face === null) {
					setRoute(undefined);
					return undefined;
				}
				setRoute(face.getSnapshot());
				return face.subscribe(() => setRoute(face.getSnapshot()));
			}, [ctx, sessionId]);
			return route;
		}

		/** Weighted output tokens for one streamed string: CJK ~1.5 chars/token, the rest ~4. */
		function tokenWeight(text) {
			if (typeof text !== 'string' || text.length === 0) return 0;
			let cjk = 0;
			let other = 0;
			for (const char of text) {
				const code = char.codePointAt(0) ?? 0;
				const wide = (code >= 0x3040 && code <= 0x30ff)
					|| (code >= 0x3400 && code <= 0x4dbf)
					|| (code >= 0x4e00 && code <= 0x9fff)
					|| (code >= 0xac00 && code <= 0xd7af)
					|| (code >= 0xf900 && code <= 0xfaff)
					|| (code >= 0xff00 && code <= 0xffef);
				if (wide) cjk += 1;
				else other += 1;
			}
			return cjk / 1.5 + other / 4;
		}

		/**
		 * Instantaneous output speed of the newest assistant attempt.
		 *
		 * Only tokens whose chunk arrived within the last SPEED_WINDOW_MS count,
		 * so a pause inside a reasoning block reads as 0 instead of being
		 * averaged away by everything produced before it. The provider's exact
		 * `usage` total, when it arrives, rescales the per-chunk character
		 * estimates; the usage chunk itself is never counted as new tokens.
		 * @param entries - `binding.eventSource.getSnapshot().entries`.
		 * @param now - wall clock in milliseconds.
		 * @returns `{tps}`; 0 when no tokens arrived inside the window.
		 */
		function instantSpeed(entries, now) {
			if (!Array.isArray(entries) || entries.length === 0) return { tps: 0 };
			let attemptId;
			let firstToken = null;
			let total = 0;
			let recent = 0;
			let exact = null;
			const windowStart = now - SPEED_WINDOW_MS;
			// The live tail is short; a long durable history behind it never needs
			// reading, so bound the scan even when a Session has thousands of rows.
			const stop = Math.max(0, entries.length - 600);
			for (let index = entries.length - 1; index >= stop; index -= 1) {
				const entry = entries[index];
				if (entry === null || typeof entry !== 'object') continue;
				if (entry.type !== 'transient') {
					if (attemptId !== undefined) break;
					continue;
				}
				const event = entry.event;
				const data = event?.data;
				if (data === null || typeof data !== 'object') continue;
				if (attemptId === undefined) attemptId = data.attemptId;
				if (data.attemptId !== attemptId) break;
				const chunk = data.chunk;
				if (chunk === null || typeof chunk !== 'object') continue;
				const time = typeof event.time === 'number' ? event.time : null;
				let tokens = 0;
				if (chunk.type === 'text-delta' || chunk.type === 'reasoning-delta') {
					if (typeof chunk.text === 'string' && chunk.text !== '') tokens = tokenWeight(chunk.text);
				} else if (chunk.type === 'tool-call-delta') {
					// Tool arguments stream as raw JSON; their characters are output tokens too.
					if ((typeof chunk.argumentsDelta === 'string' && chunk.argumentsDelta !== '')
						|| typeof chunk.name === 'string') {
						tokens = tokenWeight(typeof chunk.argumentsDelta === 'string' ? chunk.argumentsDelta : '');
					}
				} else if (chunk.type === 'usage' && chunk.usage !== null && typeof chunk.usage === 'object'
					&& typeof chunk.usage.outputTokens === 'number') {
					exact = chunk.usage.outputTokens;
				}
				if (tokens > 0) {
					total += tokens;
					if (time !== null && time >= windowStart) recent += tokens;
					if (time !== null) firstToken = firstToken === null ? time : Math.min(firstToken, time);
				}
			}
			if (attemptId === undefined || firstToken === null) return { tps: 0 };
			if (exact !== null && exact > 0 && total > 0) recent *= exact / total;
			if (recent <= 0) return { tps: 0 };
			// A stream younger than the window reports over its own age, so the
			// first visible number is not diluted by time before any token existed.
			const span = Math.max(0.2, Math.min(SPEED_WINDOW_MS / 1000, (now - firstToken) / 1000));
			const tps = recent / span;
			return { tps: Number.isFinite(tps) && tps > 0 ? tps : 0 };
		}

		/** One speed reading for display: whole numbers above 10, one decimal below. */
		function speedText(tps) {
			const value = Number(tps);
			if (!Number.isFinite(value) || value <= 0) return '0';
			return value >= 10 ? String(Math.round(value)) : value.toFixed(1);
		}

		/** Whether two readings would render the same chip, so a poll can skip the rerender. */
		function sameSpeed(left, right) {
			if (left === null || left === undefined) return right === null || right === undefined;
			if (right === null || right === undefined) return false;
			return speedText(left.tps) === speedText(right.tps);
		}

		/** The instantaneous reading for the current window state. */
		function speedReading(entries) {
			return instantSpeed(entries, Date.now());
		}

		/** Tooltip for one reading. */
		function speedTitle(speed, t) {
			return t('speed.title', { tps: speedText(speed.tps) });
		}

		/**
		 * Live generation speed of the Session the main view shows.
		 *
		 * Polled rather than subscribed: a Session's event source may be created
		 * after this widget mounts. Each tick recomputes the trailing window, so a
		 * pause drops the chip to 0 instead of leaving an old average behind. The
		 * window lives in memory, so this never touches the network or the host.
		 * @param ctx - Client context.
		 * @param sessionId - Session shown in the main view.
		 * @param active - Whether this vendor panel is on screen.
		 * @returns `{tps}`, or null while no Session is on screen.
		 */
		function useTokenSpeed(ctx, sessionId, active) {
			const [reading, setReading] = React.useState(null);
			React.useEffect(() => {
				if (active !== true || !sessionId) {
					setReading(null);
					return undefined;
				}
				let stopped = false;
				const read = () => {
					if (stopped) return;
					let next = null;
					try {
						const binding = sessionsOf(ctx)?.binding?.(sessionId);
						const entries = binding?.eventSource?.getSnapshot?.()?.entries;
						next = Array.isArray(entries) ? speedReading(entries) : null;
					} catch {
						next = null;
					}
					setReading((previous) => (sameSpeed(previous, next) ? previous : next));
				};
				read();
				const timer = window.setInterval(read, SPEED_POLL_MS);
				return () => {
					stopped = true;
					window.clearInterval(timer);
				};
			}, [ctx, sessionId, active]);
			return reading;
		}

		/**
		 * Read the gate lists once per mount (and again on a manual refresh).
		 */
		function useGate(stamp) {
			const [gate, setGate] = React.useState(null);
			React.useEffect(() => {
				let live = true;
				const read = async () => {
					try {
						const response = await fetch(CONFIG_ENDPOINT, { cache: 'no-store' });
						const body = await response.json().catch(() => null);
						if (!live || !response.ok || body === null) return;
						setGate(body);
					} catch {
						// keep the built-in lists; the gate still works without the host
					}
				};
				void read();
				return () => {
					live = false;
				};
			}, [stamp]);
			return gate;
		}

		/**
		 * Poll one host proxy route; stops entirely while the mode is inactive.
		 * `busy` tracks a manual refresh only, so the spin starts on the click and
		 * stops when that request settles.
		 */
		function useResource(endpoint, active, stamp) {
			const [payload, setPayload] = React.useState(null);
			const [failure, setFailure] = React.useState(null);
			const [busy, setBusy] = React.useState(false);
			React.useEffect(() => {
				if (!active) return undefined;
				let live = true;
				// stamp 0 is this hook's first run; every later run came from a click.
				const manual = stamp > 0;
				if (manual) setBusy(true);
				const read = async () => {
					try {
						const response = await fetch(endpoint, { cache: 'no-store' });
						const body = await response.json().catch(() => null);
						if (!live) return;
						if (!response.ok || body === null || body.error) {
							// Keep the last good reading: a failed poll must neither blank
							// the panel nor surface the error text.
							setFailure(String(body?.error ?? `HTTP ${response.status}`));
							return;
						}
						setPayload(body);
						setFailure(null);
					} catch (error) {
						if (!live) return;
						setFailure(String(error?.message ?? error));
					} finally {
						if (live && manual) setBusy(false);
					}
				};
				void read();
				const timer = window.setInterval(read, POLL_MS);
				return () => {
					live = false;
					window.clearInterval(timer);
					if (manual) setBusy(false);
				};
			}, [endpoint, active, stamp]);
			return { payload, failure, busy };
		}

		/** Slow clock so the countdowns move without a new fetch. */
		function useTicker(active) {
			const [, bump] = React.useState(0);
			React.useEffect(() => {
				if (!active) return undefined;
				const timer = window.setInterval(() => bump((n) => n + 1), 30_000);
				return () => window.clearInterval(timer);
			}, [active]);
		}

		// ── view ──────────────────────────────────────────────────────────────
		/** Separator-spanning toggle: the whole rule is the expand/collapse target. */
		function HandleBar({ open, onToggle, t }) {
			const label = t(open ? 'collapse.title' : 'expand.title');
			return jsx('button', {
				type: 'button',
				className: 'gg-handle-bar',
				'aria-label': label,
				'aria-expanded': open ? 'true' : 'false',
				title: label,
				onClick: onToggle,
				children: jsx('svg', {
					viewBox: '0 0 16 16',
					width: '12',
					height: '12',
					fill: 'none',
					stroke: 'currentColor',
					strokeWidth: '1.6',
					strokeLinecap: 'round',
					strokeLinejoin: 'round',
					children: jsx('path', { d: open ? 'M4 6l4 4 4-4' : 'M4 10l4-4 4 4' }),
				}),
			});
		}

		/** The one refresh control every mode shares. */
		function RefreshButton({ busy, onRefresh, t }) {
			return jsx('button', {
				type: 'button',
				className: 'gg-refresh',
				title: t('refresh'),
				'aria-label': t('refresh'),
				'aria-busy': busy ? 'true' : 'false',
				'data-busy': busy ? '1' : '0',
				onClick: onRefresh,
				children: jsx('svg', {
					viewBox: '0 0 16 16',
					width: '13',
					height: '13',
					fill: 'none',
					stroke: 'currentColor',
					strokeWidth: '1.5',
					strokeLinecap: 'round',
					strokeLinejoin: 'round',
					'aria-hidden': 'true',
					children: [
						jsx('path', { d: 'M13.2 8a5.2 5.2 0 1 1-1.7-3.85' }),
						jsx('path', { d: 'M13.2 2.1v2.85h-2.85' }),
					],
				}),
			});
		}

		/** One expanded window: name + percentage line, bars, countdown. */
		function Row({ row, t }) {
			const elapsed = elapsedOf(row.resetsAt, row.key);
			const label = LABELLED.includes(row.key) ? t(`window.${row.key}`) : humanize(row.key);
			// A spent window says so in the user's language instead of leaking
			// the host's status token into the countdown slot.
			const tail = row.status === 'ok'
				? remaining(row.resetsAt, t)
				: row.status === 'rate-limited' ? t('status.limited')
					: row.status === 'exhausted' ? t('status.exhausted')
						: row.status;
			return jsxs('div', {
				className: 'gg-row',
				children: [
					jsxs('div', {
						className: 'gg-line',
						children: [
							jsx('b', { children: label }),
							jsx('span', { className: 'gg-value', children: percentText(row.percent) }),
						],
					}),
					jsxs('div', {
						className: 'gg-pair',
						children: [
							jsxs('div', {
								className: 'gg-stack',
								children: [
									jsx('div', {
										className: 'gg-quota',
										children: jsx('div', {
											className: 'gg-quota-fill',
											style: { width: `${row.percent}%`, background: toneOf(row.percent) },
										}),
									}),
									elapsed === null ? null : jsx('div', {
										className: 'gg-clock',
										title: t('time.title', { pct: Math.round(elapsed * 100) }),
										children: [
											jsx('div', { className: 'gg-clock-past', style: { width: `${elapsed * 100}%` } }),
											jsx('div', { className: 'gg-clock-left', style: { width: `${(1 - elapsed) * 100}%` } }),
										],
									}),
								],
							}),
							jsx('span', {
								className: 'gg-countdown',
								title: row.resetsAt === null ? '' : new Date(row.resetsAt).toLocaleString(),
								children: tail,
							}),
						],
					}),
				],
			}, row.key);
		}

		/**
		 * The quota panel both GO and Command Code use: rail badge, collapsible
		 * body, optional footer summary.
		 */
		function QuotaPanel({ t, name, short, payload, failure, busy, open, onToggle, onRefresh, wide, footer, speed = null }) {
			const rows = windowRows(payload);
			const monthly = rows.find((row) => row.key === 'monthly') ?? rows[rows.length - 1] ?? null;

			if (!wide) {
				return jsx('div', {
					className: 'gg-rail',
					title: monthly === null ? t('rail.plain', { name }) : t('rail.title', { name, pct: percentText(monthly.percent) }),
					style: monthly === null ? undefined : { color: toneOf(monthly.percent) },
					children: monthly === null ? (short ?? 'GO') : percentText(monthly.percent),
				});
			}

			const compact = rows.length === 0
				? ((failure !== null || payload !== null) ? '—' : t('loading'))
				: denseNodes(rows, t);
			// The collapsed line carries the instantaneous speed, so the window
			// names move into tooltips: all three percentages stay on the line
			// inside the sidebar width, and the speed gets its own slot.
			let collapsed = compact;
			if (!open && speed !== null) {
				const parts = rows.length === 0 ? [] : denseNodes(rows, t, true);
				if (parts.length > 0) parts.push(jsx('span', { className: 'gg-sep', children: '·' }, 'speed-sep'));
				parts.push(jsx('span', {
					className: speed.tps > 0 ? 'gg-speed' : 'gg-speed gg-speed--idle',
					title: speedTitle(speed, t),
					children: t('speed.label', { tps: speedText(speed.tps) }),
				}, 'speed'));
				collapsed = parts;
			}

			const body = [];
			if (payload === null && failure === null) body.push(jsx('div', { className: 'gg-note', children: t('loading') }));
			if (payload !== null && rows.length === 0) body.push(jsx('div', { className: 'gg-note', children: t('empty') }));
			if (open) {
				for (const row of rows) body.push(jsx(Row, { row, t }, row.key));
				if (footer !== null && footer !== '') body.push(jsx('div', { className: 'gg-summary', children: footer }));
			}

			return jsxs('div', {
				className: 'gg-root',
				children: [
					jsx('span', { className: 'gg-rule gg-rule--l' }),
					jsx('span', { className: 'gg-rule gg-rule--r' }),
					jsx(HandleBar, { open, onToggle, t }),
					jsxs('div', {
						className: 'gg-head',
						children: [
							jsx('span', { children: name }),
							jsxs('span', {
								className: 'gg-head-right',
								children: [
									open && speed !== null && speed !== undefined
										? jsx('span', {
											className: speed.tps > 0 ? 'gg-speed' : 'gg-speed gg-speed--idle',
											title: speedTitle(speed, t),
											children: t('speed.label', { tps: speedText(speed.tps) }),
										}, 'speed')
										: null,
									open
										? jsx(RefreshButton, { busy, onRefresh, t }, 'refresh')
										: jsx('span', { className: 'gg-dense', children: collapsed }, 'dense'),
								],
							}),
						],
					}),
					...body,
				],
			});
		}

		function Widget(props) {
			const t = props.t || ((key) => key);
			const ctx = props.pluginContext;
			const [open, setOpen] = React.useState(readOpen);
			const [stamp, setStamp] = React.useState(0);

			// 0.3 still hands every occupant the standard `useSessions` selector
			// hook; keep the injected sessions service as the fallback source.
			const fromProps = typeof props.useSessions === 'function' ? props.useSessions(mainViewId) : undefined;
			const fromCtx = useMainSessionId(ctx);
			const sessionId = fromProps ?? fromCtx;
			const route = useRoute(ctx, sessionId);
			const gate = useGate(stamp);
			const config = gateOf(gate);
			// Fail closed: without a way to see the Session's route, stay hidden
			// rather than claim a route this build cannot observe.
			const observableRoute = observable(ctx);
			const mode = observableRoute ? modeOf(route, config) : 'hidden';
			const speed = useTokenSpeed(ctx, sessionId, mode !== 'hidden');

			const go = useResource(GO_ENDPOINT, mode === 'go', stamp);
			const commandCode = useResource(CC_ENDPOINT, mode === 'commandcode', stamp);
			const balance = useResource(BALANCE_ENDPOINT, mode === 'deepseek', stamp);

			useTicker((mode === 'go' || mode === 'commandcode') && open);
			React.useEffect(() => {
				writeOpen(open);
			}, [open]);

			if (mode === 'hidden') return null;

			const refresh = () => setStamp((n) => n + 1);

			// ── DeepSeek direct route: one line with the account balance ──────────
			if (mode === 'deepseek') {
				const wallet = balance.payload;
				const amount = wallet === null ? null : money(wallet.balance, wallet.currency);
				const bonus = wallet !== null && wallet.bonus > 0 ? t('balance.bonus', { amount: money(wallet.bonus, wallet.currency) }) : '';
				if (!props.wide) {
					return jsx('div', {
						className: 'gg-rail',
						title: amount === null ? t('balance.name') : t('balance.title', { amount }),
						children: jsx('span', {
							className: 'gg-rail-money',
							style: { color: wallet === null ? undefined : balanceTone(wallet.balance) },
							children: wallet === null ? t('rail.deepseek') : compactMoney(wallet.balance, wallet.currency),
						}),
					});
				}
				return jsxs('div', {
					className: 'gg-balance',
					children: [
						jsx('span', { className: 'gg-balance-name', children: t('balance.name') }),
						jsxs('span', {
							className: 'gg-balance-right',
							children: [
								jsx('span', { className: 'gg-balance-label', children: t('balance.label') }),
								jsx('span', {
									className: 'gg-balance-value',
									title: bonus,
									style: { color: wallet === null ? undefined : balanceTone(wallet.balance) },
									children: amount === null ? t('balance.unknown') : amount,
								}),
								speed === null ? null : jsx('span', {
									className: speed.tps > 0 ? 'gg-speed' : 'gg-speed gg-speed--idle',
									title: speedTitle(speed, t),
									children: t('speed.label', { tps: speedText(speed.tps) }),
								}, 'speed'),
								jsx(RefreshButton, { busy: balance.busy, onRefresh: refresh, t }),
							],
						}),
					],
				});
			}

			// ── Quota vendors: GO and Command Code share the panel ────────────────
			const active = mode === 'go' ? go : commandCode;
			return jsx(QuotaPanel, {
				t,
				name: t(mode === 'go' ? 'title.go' : 'title.commandcode'),
				short: mode === 'go' ? 'GO' : 'CC',
				payload: active.payload,
				failure: active.failure,
				busy: active.busy,
				open,
				onToggle: () => setOpen((value) => !value),
				onRefresh: refresh,
				wide: props.wide,
				footer: mode === 'commandcode' ? summaryLine(active.payload, t) : null,
				speed,
			});
		}

		/** Registered component: hands the Client context to the widget for the gate. */
		function boundWidget(ctx) {
			const Bound = (props) => jsx(Widget, { ...props, pluginContext: ctx });
			Bound.displayName = 'UsageHub';
			return Bound;
		}

		/**
		 * This bundle's own detail page (Settings → Plugins → the row's detail):
		 * badge links to npm and the repository. Renders null for any other
		 * subject, which is what the slot expects from an entry with nothing to
		 * say about it.
		 */
		function DetailLinks(props) {
			const subject = props?.subject;
			if (subject === undefined || subject.kind !== 'bundle' || subject.pkg?.name !== PACKAGE_NAME) return null;
			const t = typeof props.t === 'function'
				? props.t
				: (key) => ({ 'detail.links': 'Links', 'detail.npm': 'npm', 'detail.repo': 'GitHub', 'detail.catalog': 'Catalog' })[key] ?? key;
			const badge = (href, alt, src) => jsx('a', {
				href,
				target: '_blank',
				rel: 'noopener noreferrer',
				style: { display: 'inline-flex', lineHeight: 0 },
				children: jsx('img', { alt, src, style: { height: '20px' } }),
			});
			const link = (href, text) => jsx('a', {
				href,
				target: '_blank',
				rel: 'noopener noreferrer',
				children: text,
			});
			return jsxs('section', {
				style: { display: 'flex', flexDirection: 'column', gap: '8px', padding: '12px 0' },
				children: [
					jsx('div', { style: { fontWeight: 600 }, children: t('detail.links') }),
					jsxs('div', {
						style: { display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' },
						children: [
							badge(NPM_URL, 'npm downloads', 'https://img.shields.io/npm/dm/dsh-usage-switch?style=flat&logo=npm&label=npm%20downloads&color=brightgreen&labelColor=555'),
							badge(`${REPO_URL}/stargazers`, 'GitHub stars', 'https://img.shields.io/github/stars/zhufei1000/dsh-usage-switch?style=flat&logo=github&label=Stars&color=yellow&labelColor=555'),
							badge(NPM_URL, 'npm version', 'https://img.shields.io/npm/v/dsh-usage-switch?style=flat&logo=npm&label=npm&color=blue&labelColor=555'),
							badge(CATALOG_URL, 'Awesome DSH Plugin', 'https://img.shields.io/badge/Awesome%20DSH%20Plugin-listed-8b5cf6?style=flat&labelColor=555'),
						],
					}),
					jsxs('div', {
						style: { display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '13px' },
						children: [
							link(NPM_URL, t('detail.npm')),
							link(REPO_URL, t('detail.repo')),
							link(CATALOG_URL, t('detail.catalog')),
						],
					}),
				],
			});
		}

		return {
			inject: ['slots', 'locale', 'sessions'],
			apply(ctx) {
				ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-usage-switch: strings');
				// 0.3: the sidebar entry declares `sidebar.footer.action` after the
				// plugins load, and `register()` throws on a slot that is not
				// declared yet. `slots.inject` is the service's own wait: it runs
				// the callback now when the seat exists, otherwise when the
				// declaring `register()` commits, and again on every later
				// declaration. The registration lives in this plugin's fiber.
				ctx.slots.inject('sidebar.footer.action', () => ctx.slots.register({
					name: 'sidebar.footer.action',
					id: 'dsh-usage-switch',
					order: 20,
					label: 'Usage',
					locale: NS,
				}, boundWidget(ctx)));
				// Same wait for the plugin detail page: our own row's page gets the
				// npm and repository links instead of a bare package name.
				ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
					name: 'plugins.detail.section',
					id: 'dsh-usage-switch:links',
					order: 10,
					label: 'Links',
					locale: NS,
				}, DetailLinks));
			},
		};
	},
});
