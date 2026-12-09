# 插件详情：dsh-usage-switch

## 一句话

侧边栏底部的用量中心：按当前会话的模型路由，显示 OpenCode GO 额度、Command Code 额度或 DeepSeek 余额。

## 三种模式

| 当前会话的模型路由 | 显示 |
|---|---|
| `opencode-go`（`providers` 可配） | GO 额度面板：折叠一行读数，展开三窗口 |
| `commandcode`（`commandCodeProviders` 可配） | Command Code 额度面板：同样三窗口，底部多一行套餐名与 `$已用/$总额` |
| `deepseek-account` / `deepseek`（`deepseekProviders` 可配） | 一行 `DeepSeek 余额 ¥12.34`，窄栏 `¥3.6` |
| 其它 provider | 不渲染，不轮询 |

## 界面

- 面板顶部是一条 1px 分隔线，左右两段中间放箭头；**整条线都是展开/收拢的点击区域**，只有这条线有 hover 反馈。
- 收起：一行「厂商名」+ 右侧紧凑读数（`五小时 8% · 周 32% · 月 78%`），百分比与展开态的条同色。
- 展开：每窗口一行「名称 + 百分比（水平居中）」，下面配额条（绿/黄/红）+ 时间进度条（灰已过 / 蓝剩余）+ 重置倒计时；Command Code 模式再补一行 `PRO · $12.34 / $40.00 · 42 次请求`。
- 标题右侧刷新是图标按钮：hover 有底色，点击转圈，请求结束即停。
- 窄侧栏（56px）显示 36px 徽标：额度模式显示月百分比，余额模式显示 `¥3.6`。

## 数据来源

- OpenCode GO：网关 `/v1/usage`，Bearer 来自 `goCredentialRef`。
- Command Code：`/alpha/whoami`、`/alpha/usage/summary`、`/alpha/billing/credits`、`/alpha/billing/subscriptions` 四路并发读取，宿主折叠为 `{usage:{rolling,weekly,monthly}}`；百分比 = `used ÷ cap`，与金额同源。
- DeepSeek：DSH 账号服务 `deepseekAccount.getBalance()`，优先 CNY，`normal_wallets` + `bonus_wallets`。

## 余额着色

`< 10` 红、`10 – 50` 黄、`≥ 50` 绿，宽栏与窄栏同一规则；未知金额不上色。

## 失败与隐私

- 读失败不显示错误、不清空面板，保留上一次成功读数；从未成功时显示 `—`。
- 浏览器只拿百分比、状态、重置时间、套餐名、金额摘要与门控配置；API key 只在宿主进程内使用。
- 读数在宿主内存缓存（`cacheMs` / `balanceCacheMs`），非当前模式不轮询。

## 已知边界

- 只看主视图会话；同时开多个会话时跟着当前打开的那个。
- Command Code 的 `resetsAt` 由接口的 epoch 毫秒换算成 ISO；缺失时该行只显示百分比。
- 不提供历史曲线、按模型拆分或预算告警。
