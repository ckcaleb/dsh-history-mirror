# 跨设备历史镜像（dsh-history-mirror）

通过一个私有 Git 仓库，在电脑 DSH（Web）与手机/平板 Android 版 DSH Go 之间共享：

- 对话历史：**只读查看**，或按需**搬家到本机**成为新的本机会话；
- **用户级技能**：`~/.dsh/skills`、`~/.agents/skills` 下的 Skill；
- **MCP 服务器配置**：当前 profile 的 MCP 服务器定义（密钥值默认不发布）。

同一个插件同时带两套界面：

- 电脑 DSH Web：侧栏「历史镜像」整页面板；
- 手机/平板 DSH Go：原生面板（对话详情「插件」页签、聊天气泡面板、「全部功能」）。

第一版支持 DSH `0.3.0-rc.2`（DSH Go v2.3.3 本机引擎）与 `0.3.0-rc.4`（电脑 DSH）。

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。

能力分类：会话与消息（`session`）。

> 说明：本插件通过 Git 同步对话原始日志与配置，请只使用你信任的**私有**仓库；第三方插件会以你的权限运行，收录不等于安全审查。

![历史镜像只读对话](docs/screenshots/history-readonly.png)

![历史镜像用户技能](docs/screenshots/skills-tab.png)

## 安装

### 从插件市场 / npm（发布后）

```sh
dsh plugin --profile web add dsh-history-mirror
```

### 从 GitHub 源码安装

```sh
dsh plugin --profile web add github:ckcaleb/dsh-history-mirror
```

### 电脑 DSH Web

在插件目录外层执行：

```sh
dsh plugin --profile web add /绝对路径/dsh-history-mirror
```

也可以把 `dsh-history-mirror-0.1.0.tgz` 安装到当前 profile，或把插件目录交给用户，在 DSH 的
「插件 → 添加插件」选择本地目录。安装后刷新页面，侧栏出现「历史镜像」。

### 手机 / 平板 Android DSH Go

先打包：

```sh
npm pack --ignore-scripts
```

把生成的 `dsh-history-mirror-0.1.0.tgz` 传到手机/平板的「下载」目录，然后：

1. 打开 DSH Go →「设置」→「插件」→「已安装」→「从本地导入」；
2. 选择这个 `.tgz`，确认包名与版本后安装；
3. 重启本机引擎（或重新打开 App），在对话详情「插件」页签 / 聊天气泡面板 /「全部功能」中打开「历史镜像」。

也可以在 DSH Go 的「终端」里把插件目录放到 `/root/.dsh/dsh-go/plugins/dsh-history-mirror`，再执行：

```sh
dsh plugin --profile web add /root/.dsh/dsh-go/plugins/dsh-history-mirror
```

## 首次配置同步仓库

1. 在 GitHub/Gitee 等平台创建一个**私有**空仓库（不要勾选初始化 README），
   或准备一个你能通过 SSH/HTTPS 读写的私有 Git 地址。
2. 每台设备打开「历史镜像」，展开「同步设置」，填写：
   - **同步仓库地址**：例如 `git@github.com:you/dsh-history.git`，或 `https://github.com/you/dsh-history.git`；
   - **分支**：默认 `main`；
   - **本机显示名**：例如「电脑」「手机」「平板」；
   - **本机 DSH 网页地址**（可选）：其他设备可点「远程继续」打开源设备；
   - 点「保存设置」。
3. 每台设备先点一次「发布本机」建立自己的命名空间；之后任意设备点「立即更新」会拉取其他设备的最新镜像。
   要把本机的新变化上传，再点一次「发布本机」。Web 面板发布前会显示一次确认，说明会上传完整原始日志等敏感内容。

Git 认证使用本机已有的 SSH Agent / Git 凭据助手；也支持把 token 写进 HTTPS 地址。
同步命令不会弹出交互式提示，失败会在面板显示原因。

## 界面说明

- **对话**：左侧按设备列出会话；点开是只读快照，没有输入框。
  - 其他设备的会话：可「搬家到本机」到所选工作区，生成**新的本机会话 ID**，不覆盖现有会话；
  - 有网页地址的源设备：可点「远程继续」在源设备上继续对话；
  - 「打开本机会话」跳转到本机会话列表。
- **用户技能**：本机技能只读展示；其他设备的技能可「复制到本机」。同名冲突时默认不覆盖，
  需再点「覆盖并复制」。
- **MCP 配置**：本机 MCP 只读展示；其他设备的配置可「复制配置」，写入当前 profile 的
  `mcp-server-<name>` 独立行。同名冲突同样需确认覆盖。
- **立即更新 / 发布本机 / 刷新**：同步操作全部手动触发，没有后台自动同步；「立即更新」只获取远端更新，不会上传本机内容。
- **单项发布**：打开本机会话后点「发布此对话」，或在本机技能 / MCP 行点「发布此技能 / 发布此配置」，只把这一项追加到本机镜像目录，不会删除已经发布的其他内容；「发布本机」仍会发布全部本机内容。
- **列表折叠**：对话、用户技能、MCP 页里每个设备/来源分组标题都可以点击展开或收起；本机会话行右侧也有「发布」按钮。
- **DSH Go 快捷入口**：手机/平板的输入框上方胶囊行会直接出现「历史镜像」胶囊，点一下打开原生面板；此外仍可从「插件」胶囊、对话详情「插件」页签或「全部功能」进入。
- **技能导出到下载目录**：每次「复制到本机 / 覆盖并复制」普通技能时，除安装到 `~/.dsh/skills` 外，还会把主文件导出为 `<技能名>.md` 到下载目录（Android DSH Go 为 `/sdcard/Download`，需在设置里开启“访问手机文件”；电脑使用 XDG 下载目录或 `~/Downloads`）。带 `apps` 等标记的 DSH Go 手机操控技能会被自动识别，只导出到下载目录，不写入 `~/.dsh/skills`，需要在 DSH Go 的「设置 → 手机操控 → 手机技能 → 导入手机技能」中导入确认。
- **已同步状态**：对话、用户技能、MCP 已与上次发布一致时显示「已同步」并禁用发布按钮；本机内容之后再修改会恢复为「发布」。

## 数据与安全说明

- 本插件不包含任何账号、令牌或同步仓库地址，首次安装后需要你在「同步设置」里自行填写。
- 对话发布会包含完整原始日志，可能含敏感信息；MCP 密钥值不会发布，复制到本机后需要重新填写。
- 同步由 Git 凭据助手或写进同步地址的访问令牌完成；请只使用私有仓库，并按需轮换令牌。

## 许可证

[MIT](LICENSE)

## 同步了什么、没同步什么

会发布/复制：

- 普通会话（排除 subagent 子会话；空白会话不发布）的规范化快照和完整原始日志；
- 用户级技能目录/文件（保持目录结构与可执行位）；
- 当前 profile 的 MCP 服务器定义：`transport`、`command`、`args`、`cwd`、`url`、
  `env`、`headers`、超时和 `toolLoading` 等；`${credential:REF}` 模板原样保留。

**不搬**：项目技能（`.dsh/skills`、`.agents/skills`）、插件、模型提供商/API Key、DSH 设置、
工作区文件、其他凭据。

### 隐私与密钥

- 请只使用**私有仓库**。发布的会话会包含完整原始日志（用于对话搬家），其中可能有敏感内容；
  只读面板使用去掉系统提示与上下文注入的规范化快照。
- MCP 的 `env` / `headers` 中名字像密钥的项（`TOKEN`、`API_KEY`、`SECRET`、`PASSWORD`、
  `Authorization` 等）以及 URL 中的敏感查询参数、用户名密码不会发布，值会变成空字符串；
  目标设备复制后，面板会列出需要补填的键。
- MCP 的 OAuth 配置不会复制，需要在目标设备重新授权。
- 技能文件会原样复制，可能依赖源设备的环境。
- 图片/文件附件只记录占位信息，不复制附件原始字节。

## 数据位置

- 插件自有数据：`$DSH_HOME/history-mirror/`
  - `settings.json`：同步仓库、分支、设备 ID/名称、网页地址、上次同步时间（权限 0600）；
  - `repo/`：独立的 Git 镜像工作树，不写入 `$DSH_HOME/sessions`。
- 镜像仓库布局（每台设备只写自己的目录）：

```text
devices/<deviceId>/
  manifest.json
  sessions/<sessionId>.json
  sessions/<sessionId>.raw.jsonl
  skills/<skillName>/...
```

## 已知限制

- 侧栏对刚导入的冷会话第一次可能显示「未命名」；在历史镜像面板或侧栏打开一次后标题即出现。
- 跨版本（DSH Go `0.3.0-rc.2` ↔ 电脑 `0.3.0-rc.4`）搬家如果遇到目标版本不认识的事件，
  会在导入前/导入后校验失败并提示，原会话不会损坏。
- 只搬家主会话；子会话、旁会话与附件不随行。
- 手机端 Git 使用 DSH Go 本机环境自带的 `/usr/bin/git`；需要先配置好访问私有仓库的 SSH/HTTPS 凭据。
- 不做自动同步；每台设备发布前都会以远端分支为基准重写自己的设备目录，整台设备的数据以最后一次发布为准。

## 开发与测试

```sh
node --test test/*.test.js
node /path/to/dsh-go/sdk/plugin-kit/bin/check.mjs . --load --app 2.3.3
```

插件无运行时 npm 依赖；Host 入口在 `lib/index.js`，Web 客户端在 `client.js`，DSH Go 原生面板在
`lib/native.js`。

English summary: a zero-dependency DSH plugin that mirrors conversations, user-level skills and
redacted MCP server configs across devices through a private Git repository. It provides a Web panel
and a DSH Go native panel, supports read-only history, moving a conversation into a new local
session, copying user skills, and copying MCP server definitions.
