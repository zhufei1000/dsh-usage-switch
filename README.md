# dsh-usage-switch

<p>
  <a href="https://www.npmjs.com/package/dsh-usage-switch"><img alt="npm downloads" src="https://img.shields.io/npm/dm/dsh-usage-switch?style=flat&logo=npm&label=npm%20downloads&color=brightgreen&labelColor=555"></a>
  <a href="https://github.com/zhufei1000/dsh-usage-switch/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/zhufei1000/dsh-usage-switch?style=flat&logo=github&label=Stars&color=yellow&labelColor=555"></a>
  <a href="https://www.npmjs.com/package/dsh-usage-switch"><img alt="npm version" src="https://img.shields.io/npm/v/dsh-usage-switch?style=flat&logo=npm&label=npm&color=blue&labelColor=555"></a>
  <a href="https://github.com/deepseek-ai/deepseek-harness"><img alt="DSH" src="https://img.shields.io/badge/DSH-%5E0.3.0%20%7C%7C%20%5E0.4.0-2f6fed?style=flat&labelColor=555"></a>
  <a href="https://awesome-dsh-plugin.com/p/zhufei1000/dsh-usage-switch/"><img alt="Awesome DSH Plugin" src="https://img.shields.io/badge/Awesome%20DSH%20Plugin-listed-8b5cf6?style=flat&labelColor=555"></a>
</p>

DSH 侧边栏底部的**用量中心**：同一个位置，按当前会话的模型路由显示不同厂商的额度/余额，其它路由下不出现、也不轮询。

| 当前会话的模型路由 | 显示 |
|---|---|
| `opencode-go` | **OpenCode GO** 额度：5 小时 / 周 / 月三窗口，折叠一行读数，展开带配额条、时间条、重置倒计时；订阅活跃时底部另有套餐、`$已用 / $上限` 与请求数摘要 |
| `commandcode` | **Command Code** 额度：同样的三窗口，外加套餐名与 `$已用 / $总额` 摘要 |
| `deepseek-account` / `deepseek` | **DeepSeek 余额**：一行 `余额 ¥12.34`，按金额上色（<10 红、10–50 黄、≥50 绿） |
| 其它 provider | 不渲染，不发起任何请求 |

> 独立的 DSH 插件实现。三个数据源都在宿主进程里读取，浏览器只拿到数字。

面板标题行、收起的紧凑条和 DeepSeek 余额行都会带一个**瞬时速度**徽标：最近 1 秒窗口内生成的 token/s，没有新 token 时归零，不显示平均值。

低于 1% 的真实用量不会被取整成 0%：显示为 `0.3%` 这样的一位小数，低于 0.1% 则显示 `<0.1%`（OpenCode GO 与 Command Code 一致）。

## 截图

| OpenCode GO | Command Code |
|---|---|
| ![OpenCode GO 额度面板](assets/screenshot-opencode-go.png) | ![Command Code 额度面板](assets/screenshot-commandcode.png) |
| 5 小时 / 周 / 月三窗口额度；折叠一行读数，展开带配额条、时间条与重置倒计时。 | 同样的三窗口，外加套餐与「$已用 / $总额」摘要（图中为 GOAT 套餐）。 |

> 侧栏底部同一个位置，跟着当前会话的模型路由切换：OpenCode GO → Command Code → DeepSeek 余额，其它 provider 下隐藏且不轮询。

## 数据从哪来

- **OpenCode GO**：`<goGateway>/v1/usage`，Bearer 用 `goCredentialRef`（默认 `OPENCODE_GO_API_KEY`）。百分比之外，宿主还会尝试读 OpenCode Console 的 `/console/api/go/status`（套餐名与各窗口的美元金额）和 `/console/api/usage/models`（当前订阅周期内 `opencode-go` 的请求数）；这两个 Console 接口不可用或订阅已结束时静默退回纯百分比显示，不报错、不伪造 `$0`。
- **Command Code**：四个只读 `/alpha/*`（whoami / usage summary / billing credits / billing subscriptions），由宿主折叠成同一套窗口形状；百分比与金额同源（`used ÷ cap`），不会出现百分比和钱对不上的情况。
- **DeepSeek 余额**：DSH 账号服务 `deepseekAccount.getBalance()` —— 与登录共用凭据，插件不接触密钥；优先 CNY，其次 USD，赠送额度求和后放在 tooltip。

- **补齐网关要求的 `x-opencode-session`**：GO 网关会拒绝缺少该头的对话请求（`400 MissingSessionID`），插件在运行时通过 `llm/stream` + `AsyncLocalStorage` 补上真实会话 id，不改 DSH 安装文件。
- **`/quota` 命令**：一次打印三家的额度/余额，缺哪家就写哪家的原因。

## 安装

从 npm（推荐：单个 tarball、带 integrity 校验）：

```bash
dsh plugin --profile desktop add dsh-usage-switch
```

或直接从源码仓库：

```bash
dsh plugin --profile desktop add github:zhufei1000/dsh-usage-switch
```

装好后刷新 DSH 界面（`Ctrl+R`）。凭据放在 `$DSH_HOME/.credentials.yaml` 的 `refs`（或在设置页填）：

```yaml
refs:
  OPENCODE_GO_API_KEY: oc_...
  COMMAND_CODE_API_KEY: cc_...
```

DeepSeek 余额不需要额外 key —— 用 DSH 账号登录态。

### 从自建索引安装（不必等社区目录）

把本仓库的索引源加进插件市场，就能在「发现」里搜到并一键安装：

```text
设置 → 插件市场 → 索引源 → 添加
https://cdn.jsdelivr.net/gh/zhufei1000/dsh-usage-switch@main/catalog/index.json
```

该索引是格式 1 的 JSON，内容取自本仓库 `catalog/index.json`，安装目标固定到一个提交号（不是浮动分支），用官方 `parseMarketIndex` 校验通过。

## 配置

设置 → 插件 → 插件配置（改完即时生效）：

| 字段 | 默认值 | 作用 |
|---|---|---|
| `goCredentialRef` | `OPENCODE_GO_API_KEY` | GO 的 credential 名 |
| `goGateway` | `https://opencode.ai/zen/go` | GO 网关根地址 |
| `commandCodeCredentialRef` | `COMMAND_CODE_API_KEY` | Command Code 的 credential 名 |
| `commandCodeBase` | `https://api.commandcode.ai` | Command Code API 根地址 |
| `cacheMs` | `45000` | 一次额度读数的复用时长 |
| `balanceCacheMs` | `60000` | 一次余额读数的复用时长 |
| `providers` | `["opencode-go"]` | 算作 GO 路由的 provider id |
| `deepseekProviders` | `["deepseek-account", "deepseek"]` | 算作 DeepSeek 直连、显示余额的 provider id |
| `commandCodeProviders` | `["commandcode"]` | 算作 Command Code 路由的 provider id |
| `showWhenUnknown` | `true` | 会话还没记录模型时是否照常显示 |
| `injectSessionHeader` | `true` | 是否给 GO 网关请求补 `x-opencode-session` |

## 判据与边界

- **看哪个会话**：`useSessions` 里 `retainedBy.mainView > 0` 的那条，即你正在看的会话。
- **看什么字段**：`sessions.binding(id).session.projections.faceOf('modelSelection')` → `{ lastUsed, next }`，`next` 已是 `pending ?? lastUsed`。
- **未知怎么办**：投影还没到、会话还没跑过模型时按 `showWhenUnknown` 处理（默认显示 GO 面板）；读不到路由（服务缺失）时**隐藏**，不猜。
- **失败不打扰**：一次读失败不清空面板、不打印错误，保留上一次成功读数；从没成功时显示 `—`。
- **隐藏零开销**：非当前模式的数据源不轮询，组件卸载后倒计时也停。

## 隐私

- 出网请求只到三家服务商：GO 网关及其 OpenCode Console API、Command Code API、DSH 账号平台；DeepSeek 余额由账号服务代理。
- 浏览器只收到百分比、状态、重置时间、套餐名、金额摘要与门控配置。
- 不写日志、不上报、不落盘；读数在宿主内存里按 `cacheMs` / `balanceCacheMs` 复用。

## 许可

MIT。见 [LICENSE](LICENSE)。
