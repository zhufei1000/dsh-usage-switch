# dsh-opencode-go-usage-gated

侧边栏底部的 **OpenCode GO 套餐用量**组件，只在**当前会话走 OpenCode GO 模型时**出现。换成 deepseek 直连、Z.ai 等其它模型路由时它会自动消失，也不再去请求 GO 的用量接口。

> 独立的 DSH 插件实现。同类插件在本仓库出现之前已有若干版本（见[同类项目](#同类项目)），本插件的代码、配置项与门控判据都是重新设计的。

## 它做什么

- **按模型路由门控**：读当前会话的 `modelSelection` 投影，只在该会话的 provider 属于 `opencode-go`（可配置）时渲染；判据是"主视图会话"，即你正在看的那个，不是最近活跃列表。
- **直连 DeepSeek 时改显示余额**：同一位置换成一行 `DeepSeek 余额 ¥12.34`（窄侧栏显示 `¥12`），数据来自 DSH 账号服务 `deepseekAccount.getBalance()` —— 与账号登录共用凭据，插件不接触任何密钥；provider 列表由 `deepseekProviders` 配置。余额数字按金额上色：**低于 10 红、10–50 黄、50 及以上绿**（按账户币种数值判断）。
- **三个窗口**：5 小时滚动 / 周 / 月，百分比 + 进度条 + 重置倒计时；面板外的窄侧栏显示 `GO xx%` 徽标。
- **同源代理**：宿主侧读 credential（默认 `OPENCODE_GO_API_KEY`）请求网关，浏览器只访问 `/go-gated/usage`，API key 永不进入前端。
- **`/goquota` 命令**：同样的数字在对话里也能看。
- **失败不喧哗**：一次读失败不会清空面板、也不打印错误文本 —— 保留上一次成功读数，数字和进度条原地不动；从没成功过时只显示一个 `—`。标题右侧是图标化的刷新按钮，点击立刻丢弃宿主缓存重新取数。
- **补齐网关要求的 `x-opencode-session`**：GO 网关会拒绝缺少该头的对话请求（`400 MissingSessionID`），插件在运行时通过 `llm/stream` + `AsyncLocalStorage` 给发往该网关的请求补上真实会话 id，不改动 DSH 的任何安装文件。
- **中英双语**：跟随 DSH 界面语言。

### Go / Go Plus / Go Teams 都适用

官方文档里三档套餐共用同一套窗口语义：5 小时限额 = 月额度的 20%，周限额 = 月额度的 50%，月额度按付费周期重置；档位差别只在**额度金额**（例如 Go $10/月、Go Plus $40/月、Go Teams 每成员 $20/月）。因此百分比读数与档位无关 —— 同一份接口响应就能覆盖三档，不需要额外字段。

官方 `/v1/usage` 的响应只有 `rolling` / `weekly` / `monthly` 三项，每项 `status`（`ok` 或限额用尽后的 `rate-limited`）、`percent`、`resetsAt`；**没有档位字段**，所以本组件不显示"Go/Plus/Teams"徽标，也不会去猜。额度用尽（`rate-limited`）时，倒计时位置显示本地化的「已用尽」。

组件按"网关返回什么就渲染什么"实现：已知窗口用固定标签，出现新的窗口键（未来档位若增加第四类窗口）会按 key 自动生成标签照常显示，不会被丢弃。

## 安装

```bash
# GitHub（推荐先移除同类插件，避免两个组件争用侧边栏与用量路由）
dsh plugin --profile desktop add github:<你在 GitHub 的账号>/dsh-opencode-go-usage-gated

# 或 npm
dsh plugin --profile desktop add dsh-opencode-go-usage-gated
```

装好后刷新 DSH 界面（`Ctrl+R`）。API key 走 DSH 的 credential：在 `$DSH_HOME/.credentials.yaml` 的 `refs` 里放 `OPENCODE_GO_API_KEY: <你的 key>`，或在设置页对应的凭据项里填。

## 配置

设置 → 插件 → 插件配置（改完即时生效，无需重启）：

| 字段 | 默认值 | 作用 |
|---|---|---|
| `credentialRef` | `OPENCODE_GO_API_KEY` | 存 API key 的 credential 名 |
| `gatewayBase` | `https://opencode.ai/zen/go` | 网关根地址，后面拼 `/v1/usage` |
| `cacheMs` | `45000` | 一次读数的复用时长（毫秒） |
| `providers` | `["opencode-go"]` | 算作 GO 路由的 provider id 列表 |
| `deepseekProviders` | `["deepseek-account", "deepseek"]` | 算作 DeepSeek 直连、显示余额的 provider id 列表 |
| `balanceCacheMs` | `60000` | 一次余额读数的复用时长（毫秒） |
| `showWhenUnknown` | `true` | 会话还没记录模型时是否照常显示 |
| `injectSessionHeader` | `true` | 是否给 GO 网关请求补 `x-opencode-session` |

## 判据与边界

- **看哪个会话**：`useSessions` 里 `retainedBy.mainView > 0` 的那条。
- **看什么字段**：`sessions.binding(id).session.projections.faceOf('modelSelection')` → `{ lastUsed, next }`，`next` 已是 `pending ?? lastUsed`。
- **未知怎么办**：投影还没到、会话还没跑过模型时按 `showWhenUnknown` 处理（默认显示），因为此时 agent 用的是 profile 里的默认模型，多数情况下正是 GO；不希望在未知阶段看到它，把它设为 `false`。
- **隐藏时零开销**：组件卸载，轮询与倒计时一并停止，不在 GO 路由上不产生任何 GO 接口流量。
- **读不到就藏**：如果当前 DSH 版本没有暴露会话模型路由（拿不到 `sessions` 服务或 `useSessions`），组件保持隐藏，而不是猜一个"大概是 GO"——门控优先于可见性。

## 数据与隐私

- 出网请求只有一个：`GET <gatewayBase>/v1/usage`，`Authorization: Bearer <key>`，由宿主进程发出。
- 浏览器只拿到窗口百分比、状态、重置时间，以及门控配置（provider 列表）与注入计数。
- 不写日志、不上报、不缓存到磁盘；读数在内存里保留 `cacheMs`。

## 同类项目

生态里早有若干 OpenCode 用量插件（例如 `yumusb/dsh-opencode-go-usage`、`Astervolans/dsh-opencode-go-usage`、`zhufei1000/dsh-opencode-go-usage-compact`），它们都解决"把套餐用量放进界面"。本插件的差异点是**按当前会话的模型路由决定是否出现**，并把这个判据与 provider 列表做成配置项；实现上（宿主代理 + 客户端门控结构、`/goquota` 命令、窗口渲染方式）是本仓库自己的代码。

## 许可

MIT。见 [LICENSE](LICENSE)。
