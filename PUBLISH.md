# 发布清单

这份文件是给自己看的操作手册，不随包发布。

## 0. 先填占位符

`package.json` 里这三处现在是 `<OWNER>` / `<YOUR NAME>`：

- `author`
- `homepage`
- `repository.url`、`bugs.url`

改成你的 GitHub 账号与仓库名（仓库名建议就用 `dsh-opencode-go-usage-gated`）。
`market/awesome-dsh-plugin-entry.yml` 里也有 `<OWNER>`，提交前一起改。

## 1. 本地自检

```bash
npm test          # usage / wire / client 三组断言
node --check index.js && node --check client.js
```

本地已经装进 `desktop` profile 的是一份 `file:` 依赖（`dsh plugin` 复制的副本），
用于验证宿主半真的能跑：

```bash
curl -s http://127.0.0.1:54978/go-gated/usage | head -c 200
# {"usage":{"rolling":{...}},...,"gate":{"providers":["opencode-go"],...}}
```

## 2. 推到 GitHub

```bash
cd dsh-opencode-go-usage-gated
git init -b main
git add -A
git commit -m "feat: dsh-opencode-go-usage-gated 1.0.0"
# 在 GitHub 上建好同名空仓库后：
git remote add origin https://github.com/<OWNER>/dsh-opencode-go-usage-gated.git
git push -u origin main
```

仓库设置里加 topic `dsh-plugin`（收录 CI 会查），仓库需创建满 1 天。

## 3. 发布 npm（推荐，非必需）

推荐理由：预构建安装，省掉 `allowBuilds` 授权步骤；市场卡片能显示下载量。

```bash
npm login
npm publish --access public
```

发布后**按产物验证**，不要只信 `npm publish` 的提示：

```bash
curl -s https://registry.npmjs.org/dsh-opencode-go-usage-gated | grep -o '"latest":"[^"]*"'
# 必须是 1.0.0；新包有时先出现 0.0.0-stage 占位，需要再发一次
```

国内镜像（`registry.npmmirror.com`）可能长时间把占位版当 `latest`，
必要时 `curl -X PUT https://registry.npmmirror.com/dsh-opencode-go-usage-gated/sync` 并等几分钟。

## 4. 提交市场收录

唯一渠道：给 `awesome-dsh-plugin/awesome-dsh-plugin` 提 PR，**只加一个文件**：

```bash
git clone https://github.com/<你的账号>/awesome-dsh-plugin
cd awesome-dsh-plugin
cp ../dsh-opencode-go-usage-gated/market/awesome-dsh-plugin-entry.yml \
   data/plugins/<OWNER>__dsh-opencode-go-usage-gated.yml
# 编辑该文件：把 <OWNER> 换成真实账号，确认 icon 指向 raw.githubusercontent.com 上的 PNG
git checkout -b add-dsh-opencode-go-usage-gated
git add data/plugins/<OWNER>__dsh-opencode-go-usage-gated.yml
git commit -m "Add <OWNER>/dsh-opencode-go-usage-gated"
git push -u origin add-dsh-opencode-go-usage-gated
```

CI 自动检查（写错会直接红叉）：

- 文件名 = `url` 推出的 slug（`<owner>__<repo>.yml`）
- `url` 是 `https://github.com/<owner>/<repo>` 形状
- `category` 取值合法（这里是 `usage`）
- `description.en` 非空、单行；含 `: ` 要加引号
- `icon` 必须是 **GitHub 托管的位图**（png/jpg/webp），不收 SVG
- 仓库 `package.json` 有 `dsh.bundle.patch`（本仓库有），仓库创建满 1 天

人工评审看：代码是否与描述一致、分类是否贴切、是否与既有条目重复。
现有生态里已有多个 OpenCode 用量插件，所以描述里**突出"按当前会话模型路由门控"**
这一点，并在 README 的 Related projects 里点名同类项目（已写好），评审更容易判断差异。

一个 PR 最多 3 条；合并后目录按日构建，站点与 npm 快照随后更新，不是立刻生效。

## 5. 把本地依赖从 file: 换成 GitHub

```bash
dsh plugin --profile desktop remove dsh-opencode-go-usage-gated
dsh plugin --profile desktop add github:<OWNER>/dsh-opencode-go-usage-gated
```

## 6. 版本号

`1.0.0` → 之后的改动按语义化版本递增；只在正式发布时改版本号，
本地调试保持当前版本即可。
