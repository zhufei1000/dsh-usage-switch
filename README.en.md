# dsh-opencode-go-usage-gated

OpenCode GO plan usage at the DSH sidebar foot — shown **only while the Session in view runs on an OpenCode GO model**, and gone the moment that Session switches to a deepseek direct route, Z.ai, or anything else. Nothing polls the GO endpoint while the widget is hidden.

> An independent DSH plugin. Earlier OpenCode usage widgets exist (see [Related projects](#related-projects)); this package's code, config surface and gating rule were written for this repository.

## What it does

- **Route-gated**: reads the main-view Session's `modelSelection` projection and renders only when that Session's provider is in the GO list (`opencode-go` by default, configurable).
- **Balance on the direct route**: the same seat shows `DeepSeek balance ¥12.34` (or `¥12` on the 56 px rail) when the Session runs on a DeepSeek direct provider, read through DSH's own account service (`deepseekAccount.getBalance()`) — the plugin never touches a key. The provider list is `deepseekProviders`.
- **Three windows**: rolling 5 h / weekly / monthly, each with a bar, percentage and reset countdown; the 56 px rail shows a compact `GO xx%` badge.
- **Same-origin proxy**: the host reads the credential (default `OPENCODE_GO_API_KEY`) and calls the gateway; the browser only talks to `/go-gated/usage`, so the API key never reaches the front end.
- **`/goquota` command**: the same numbers as chat text.
- **Quiet on failure**: a failed poll neither clears the panel nor prints an error — the last good reading stays put, and before any reading exists the widget shows a bare `—`. The refresh control at the right of the header is an icon that drops the host cache and re-reads.
- **Supplies `x-opencode-session`**: the GO gateway rejects chat requests without that header (`400 MissingSessionID`). The plugin adds the real Session id at runtime through `llm/stream` + `AsyncLocalStorage`, without patching installed DSH files.
- **Bilingual**: follows the DSH UI language.

### Go, Go Plus and Go Teams

All three tiers share one window scheme: the 5-hour limit is 20 % of the monthly allowance, the weekly limit is 50 %, and the monthly allowance resets with the billing period — tiers differ in **dollar allowance** (Go $10/mo, Go Plus $40/mo, Go Teams $20 per member/mo), not in how the windows are reported. Percentages are therefore tier-independent and one response covers all three.

The documented `/v1/usage` body carries only `rolling` / `weekly` / `monthly`, each with `status` (`ok`, or `rate-limited` once the allowance is spent), `percent` and `resetsAt`. There is **no plan field**, so this widget shows no "Go/Plus/Teams" badge and does not guess one. When a window reports `rate-limited`, the countdown slot shows a localized "Rate limited".

The widget renders whatever windows the gateway returns: known keys get fixed labels, and an unknown window key gets a generated label instead of being dropped.

## Install

```bash
# GitHub (remove an existing OpenCode usage widget first: two widgets would
# compete for the sidebar seat and the usage route)
dsh plugin --profile desktop add github:<your-account>/dsh-opencode-go-usage-gated

# or npm
dsh plugin --profile desktop add dsh-opencode-go-usage-gated
```

Reload the DSH window afterwards (`Ctrl+R`). The API key lives in DSH's credential store: put `OPENCODE_GO_API_KEY: <key>` under `refs` in `$DSH_HOME/.credentials.yaml`, or fill the credential entry in Settings.

## Configuration

Settings → Plugins → plugin configuration (applies immediately):

| Field | Default | Meaning |
|---|---|---|
| `credentialRef` | `OPENCODE_GO_API_KEY` | credential holding the API key |
| `gatewayBase` | `https://opencode.ai/zen/go` | gateway root; `/v1/usage` is appended |
| `cacheMs` | `45000` | how long one reading is reused |
| `providers` | `["opencode-go"]` | provider ids that count as a GO route |
| `deepseekProviders` | `["deepseek-account", "deepseek"]` | provider ids that count as a DeepSeek direct route (balance) |
| `balanceCacheMs` | `60000` | how long one balance reading is reused |
| `showWhenUnknown` | `true` | render before a Session reports any route |
| `injectSessionHeader` | `true` | add `x-opencode-session` to GO gateway requests |

## Semantics and limits

- **Which Session**: the one with `retainedBy.mainView > 0`.
- **Which field**: `sessions.binding(id).session.projections.faceOf('modelSelection')` → `{ lastUsed, next }`, where `next` is already `pending ?? lastUsed`.
- **Unknown route**: a Session that has not run a model yet resolves to the profile default. `showWhenUnknown` decides whether the widget shows during that window; set it to `false` to keep the footer empty until a route is recorded.
- **Zero cost when hidden**: the component unmounts, so polling and the countdown stop and no GO traffic is produced off-route.
- **Fail closed**: if the running DSH build does not expose the Session route (no `sessions` service or no `useSessions` prop), the widget stays hidden rather than guessing "probably GO" — the gate outranks visibility.

## Data and privacy

- One outbound request: `GET <gatewayBase>/v1/usage` with `Authorization: Bearer <key>`, issued by the host process.
- The browser receives percentages, status, reset instants, the gate config and an injection counter — nothing else.
- No logs, no telemetry, no disk cache; readings live in memory for `cacheMs`.

## Related projects

Several OpenCode usage widgets predate this one (`yumusb/dsh-opencode-go-usage`, `Astervolans/dsh-opencode-go-usage`, `zhufei1000/dsh-opencode-go-usage-compact`). They all put plan usage into the UI. This package differs in deciding visibility from the current Session's model route, in making that rule and the provider list configurable, and in its own host-proxy / client-gate implementation.

## License

MIT. See [LICENSE](LICENSE).
