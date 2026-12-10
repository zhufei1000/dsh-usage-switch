# 发布清单

这份文件是给自己看的操作手册，不随包发布。

**发布渠道只有两个，都是你自己的账号：**

1. 源码仓库 `github.com/zhufei1000/dsh-usage-switch`
2. 仓库里的自建索引 `catalog/index.json`（插件市场可直接添加）

**不要向 `awesome-dsh-plugin/awesome-dsh-plugin` 提交任何 PR / 分支 / 条目** —— 这个插件只属于你个人，社区目录不参与。

## 1. 本地自检

```bash
npm test        # usage / commandcode / balance / wire / client 五组断言
node --check index.js && node --check client.js
```

装了之后按产物验证，不要只看构建日志：

```bash
# 端口换成当前 GUI 的（设置 → 关于，或 netstat 里 DeepSeek Harness 的监听端口）
curl -s http://127.0.0.1:<PORT>/usage-switch/config
curl -s http://127.0.0.1:<PORT>/usage-switch/go
curl -s http://127.0.0.1:<PORT>/usage-switch/commandcode
curl -s http://127.0.0.1:<PORT>/usage-switch/deepseek
```

四条都应返回 `200` 与 JSON；`/usage-switch/commandcode` 需要 `COMMAND_CODE_API_KEY`，`/usage-switch/deepseek` 需要 DSH 账号已登录。

## 2. 发到自己的仓库

```bash
cd dsh-usage-switch
git add -A
git commit -m "feat: <改动摘要>"
git push
```

正式发布时再打标签（见第 5 节）：

```bash
git tag -a v1.1.2 -m "dsh-usage-switch 1.1.2"
git push origin v1.1.2
```

## 3. 更新自建索引

插件市场靠 `catalog/index.json` 发现版本，改完代码要同步三处：

```jsonc
// catalog/index.json
"version": "<新版本号>",
"publishTimestamp": <当前 Unix 秒>,
"commit": "<包含该版本的提交 sha>"
```

推送后 CDN 地址即为：

```text
https://cdn.jsdelivr.net/gh/zhufei1000/dsh-usage-switch@main/catalog/index.json
```

**本地验证**（用官方解析器，格式错了会直接抛错）：

```bash
node -e "const m=require('node:module');(async()=>{const p=await import('file:///D:/deepseek-harness/resources/app/dsh/node_modules/@deepseek-ai/dsh-plugin-market-index/lib/index.js');const fs=require('node:fs');const i=p.parseMarketIndex(JSON.parse(fs.readFileSync('catalog/index.json','utf8')),'https://cdn.jsdelivr.net/gh/zhufei1000/dsh-usage-switch@main/catalog/index.json');console.log(i.plugins.map(x=>x.name+'@'+x.versions[0].version))})()"
```

## 4. 发布 npm（可选）

非必需：市场卡片与 `github:` 安装都不依赖 npm。要发的话注意 **`dsh-usage-hub`、`dsh-model-usage`、`dsh-provider-quota` 已被别人占用**，本包名 `dsh-usage-switch` 是空闲的。

```bash
npm login --registry=https://registry.npmjs.org
npm publish --access public --registry=https://registry.npmjs.org
```

按产物验证：

```bash
curl -s https://registry.npmjs.org/dsh-usage-switch | grep -o '"latest":"[^"]*"'
```

## 5. 版本号

只在**正式发布**时递增；本地修复、调试构建保持当前版本号不变。

当前：`1.1.2`（1.1.0 合并 Command Code，1.1.1 改名，1.1.2 统一显示名）。

## 6. 本地依赖切到 GitHub 源

```bash
plugin_manager remove_bundle  target=dsh-usage-switch
plugin_manager install_bundle target=github:zhufei1000/dsh-usage-switch
```

装完刷新页面（`Ctrl+R`），侧栏底部按当前会话模型路由显示：GO 额度 / Command Code 额度 / DeepSeek 余额。
