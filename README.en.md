# dsh-usage-switch

<p>
  <a href="https://www.npmjs.com/package/dsh-usage-switch"><img alt="npm downloads" src="https://img.shields.io/npm/dm/dsh-usage-switch?style=flat&logo=npm&label=npm%20downloads&color=brightgreen&labelColor=555"></a>
  <a href="https://github.com/zhufei1000/dsh-usage-switch/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/zhufei1000/dsh-usage-switch?style=flat&logo=github&label=Stars&color=yellow&labelColor=555"></a>
  <a href="https://www.npmjs.com/package/dsh-usage-switch"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-usage-switch?style=flat&logo=npm&label=npm&color=blue&labelColor=555"></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img alt="DSH" src="https://img.shields.io/badge/DSH-%5E0.3.0%20%7C%7C%20%5E0.4.0-2f6fed?style=flat&labelColor=555"></a>
  <a href="https://awesome-dsh-plugin.com/p/zhufei1000/dsh-usage-switch/"><img alt="Awesome DSH Plugin" src="https://img.shields.io/badge/Awesome%20DSH%20Plugin-listed-8b5cf6?style=flat&labelColor=555"></a>
</p>

One seat at the DSH sidebar foot that follows the current Session's model route and shows the matching vendor's numbers — and nothing at all on routes it does not own.

| Route in use | Shown |
|---|---|
| `opencode-go` | **OpenCode GO quota**: rolling 5 h / weekly / monthly, one dense line collapsed, bars + window clock + countdown expanded; an active subscription adds a footer with the plan, `$used / $cap` and request count |
| `commandcode` | **Command Code quota**: the same three windows, plus the plan name and a `$used / $cap` summary |
| `deepseek-account` / `deepseek` | **DeepSeek balance**: one line, tinted (below 10 red, 10–50 amber, 50+ green) |
| any other provider | nothing renders, nothing is polled |

> An independent DSH plugin. All three readings happen in the host process; the browser only receives numbers.

The panel header, the collapsed one-liner and the DeepSeek balance row all carry an **instantaneous speed** chip: tokens generated in the last second, dropping to zero when nothing arrives — never an average.

Real usage below 1% is never rounded down to 0%: it reads `0.3%`, and anything under 0.1% reads `<0.1%` (the same for OpenCode GO and Command Code).

## Screenshots

| OpenCode GO | Command Code |
|---|---|
| ![OpenCode GO quota panel](assets/screenshot-opencode-go.png) | ![Command Code quota panel](assets/screenshot-commandcode.png) |
| Three quota windows — 5-hour, weekly and monthly. One dense line when collapsed; bars, a time track and a reset countdown when expanded. | The same three windows, plus the plan and a `$used / $cap` summary (GOAT plan shown). |

> One seat at the sidebar foot that follows the current Session's model route: OpenCode GO → Command Code → DeepSeek balance, and nothing at all on any other provider.

## Where the numbers come from

- **OpenCode GO**: `<goGateway>/v1/usage` with a Bearer key from `goCredentialRef` (default `OPENCODE_GO_API_KEY`). Beyond percentages, the host also tries OpenCode Console's `/console/api/go/status` (plan name and dollar amounts per window) and `/console/api/usage/models` (requests for `opencode-go` in the current subscription period). When either Console route is unavailable or the subscription has ended, the panel silently falls back to percentages only — no error, no fake `$0`.
- **Command Code**: four read-only `/alpha/*` reads (whoami, usage summary, billing credits, billing subscriptions) folded into the same window shape. Percentages and money share one formula (`used ÷ cap`), so they cannot disagree.
- **DeepSeek balance**: DSH's own account service, `deepseekAccount.getBalance()` — the plugin never touches the key. CNY first, then USD; the bonus wallet is summed into the tooltip.

- **Supplies `x-opencode-session`** on GO gateway requests at runtime (`llm/stream` + `AsyncLocalStorage`), because the gateway rejects chat requests without it.
- **`/quota` command**: prints all three readings, with each vendor's own failure reason when one is unavailable.

## Install

From npm (recommended: one tarball, integrity-checked):

```bash
dsh plugin --profile desktop add dsh-usage-switch
```

Or straight from the source repository:

```bash
dsh plugin --profile desktop add github:zhufei1000/dsh-usage-switch
```

Reload the DSH window afterwards (`Ctrl+R`). Keys live in `$DSH_HOME/.credentials.yaml` under `refs`:

```yaml
refs:
  OPENCODE_GO_API_KEY: oc_...
  COMMAND_CODE_API_KEY: cc_...
```

The DeepSeek balance needs no key: it uses the signed-in account.

### Install from the self-hosted index (no need to wait for the community catalog)

Add this index source in Settings → Plugin Market → Index sources, then search "usage" in Discover:

```text
https://cdn.jsdelivr.net/gh/zhufei1000/dsh-usage-switch@main/catalog/index.json
```

The index is format-1 JSON generated from `catalog/index.json` in this repository, with each version pinned to a commit (not a floating branch), and it validates against the official `parseMarketIndex`.

## Configuration

Settings → Plugins → plugin configuration (applies immediately):

| Field | Default | Meaning |
|---|---|---|
| `goCredentialRef` | `OPENCODE_GO_API_KEY` | GO credential name |
| `goGateway` | `https://opencode.ai/zen/go` | GO gateway root |
| `commandCodeCredentialRef` | `COMMAND_CODE_API_KEY` | Command Code credential name |
| `commandCodeBase` | `https://api.commandcode.ai` | Command Code API root |
| `cacheMs` | `45000` | quota reading reuse |
| `balanceCacheMs` | `60000` | balance reading reuse |
| `providers` | `["opencode-go"]` | provider ids that count as a GO route |
| `deepseekProviders` | `["deepseek-account", "deepseek"]` | provider ids that count as a DeepSeek direct route |
| `commandCodeProviders` | `["commandcode"]` | provider ids that count as a Command Code route |
| `showWhenUnknown` | `true` | render before a Session reports any route |
| `injectSessionHeader` | `true` | add `x-opencode-session` to GO gateway requests |

## Semantics

- **Which Session**: the one with `retainedBy.mainView > 0`.
- **Which field**: `sessions.binding(id).session.projections.faceOf('modelSelection')` → `{ lastUsed, next }`.
- **Unknown**: before a Session reports a route, `showWhenUnknown` decides; when the route cannot be observed at all, the widget hides rather than guessing.
- **Quiet on failure**: a failed read keeps the last good numbers and prints no error; before any success it shows `—`.
- **Zero cost when hidden**: the inactive modes do not poll, and the countdown stops with the widget.

## Privacy

- Outbound requests go only to the three vendors (GO gateway and its OpenCode Console API, Command Code API, the DSH account platform).
- The browser receives percentages, status, reset instants, plan name, money summary and the gate lists.
- No logs, no telemetry, no disk cache; readings live in host memory for the cache windows above.

## License

MIT. See [LICENSE](LICENSE).
