# dsh-mcp-skill-hub — 扩展中心

一个 DSH（DeepSeek Harness）扩展：在**本机所有项目 + 全局用户目录**范围内统一查看、检索、手动添加、本地上传并管理 **skill（技能）**，内置**可配置的 skill 市场**；另在 **MCP** 页签管理 DSH 连接的 MCP 服务器（配置写层 + 状态浏览层）。

安装后入口：**Web UI → 设置（左下角齿轮）→ 左侧「扩展中心」**，页面顶部三个页签：**技能** / **MCP** / **市场**。

> 名称说明：设置页导航与页面标题为「扩展中心」；插件中心（内置插件页）的显示名来自 `locale/{zh,en}.json` 的 `meta.title` = `dsh-mcp-skill-hub`；包身份名是 `@local/mcp-skill-hub`（见 §11）。

---

## 1. 它凭什么覆盖"本机所有项目"

不是固定某个目录，而是把三类范围叠在一起，按约定表逐个扫描**技能目录**：

| 范围 | 来源 | 说明 |
|---|---|---|
| 每个 DSH 项目（Workspace） | Host `ctx.workspaceRegistry` | 你在 DSH 里打开过的项目，自动全部纳入 |
| 自定义项目目录 | 页面「配置扫描路径 → 添加来源」，或配置行 `scan.extraRoots` | 没在 DSH 打开过的项目也能纳进来；可随时移出 |
| 全局用户目录 `~` | `os.homedir()` | 含 `~/.dsh/skills`（DSH 用户库）与按约定发现的 `~/.<执行器>/skills` |

每个范围内扫描的技能目录：

- `.dsh/skills/`、`.claude/skills/`、`.agents/skills/`、`skills/`
- 全局额外：`~/.<执行器>/skills/`（约定自动发现，如 `.qoder-cn`、`.trae-cn`、`.cc-switch`、`.qoder`）
- 判定标准：目录下有 `SKILL.md`（含 YAML frontmatter `name` / `description` / `whenToUse`）

**MCP 不在扫描范围内。** 本扩展不扫描任何 agent 的 MCP 配置文件（`.mcp.json`、`.cursor/mcp.json`、`.vscode/mcp.json`、`~/.claude.json` 等），配置行 `scan.mcpFiles` 也无效（代码里没有任何读取点）。MCP 的唯一事实来源是 profile 补丁的托管区块，见 §6。

技能行还会标注**「模型可调用」**：把扫描到的技能名与 DSH 当前会话的真实技能目录（`ctx.skills`）对比，所以能一眼看出"文件在这儿，但模型其实用不到"的那些。

## 2. 查看 / 检索（技能页签）

**分组优先**：首屏只列来源卡片，每张卡片是一个来源（`Qoder Cn 17 个技能`、`DSH 3 个技能`…），显示头像字母、条目数、可调用数、`~\\.qoder-cn\\skills` 这样的路径。空分组照常显示。顶部统计是项目数、来源数、技能数与可调用技能数。

**点开一张卡片 → 只显示该来源的内容**：面包屑「← 返回来源 / Qoder Cn / 17 个技能」+ 搜索 + 列表↔卡片切换 + 排序，下面只有这个来源的条目。没打开任何卡片时不会显示其它来源的条目或混合列表。

页面上**没有类型筛选器**：MCP 是独立页签，本页只有技能一种条目，筛选器没有可选项。

条目详情见 §8。

## 3. 配置扫描路径

「配置扫描路径」按钮打开来源清单，**只列出当前实际纳入扫描的来源**：

- **约定发现**（自动）：每个 DSH 项目与全局 `~` 下的 `.dsh/skills`、`.claude/skills`、`.agents/skills`、`skills/`，以及 `~/.<执行器>/skills`。这类来源可以**停用**（只停止扫描，磁盘不动）。
- **自定义**：添加任意本机路径 —— 技能目录（内含 `<name>/SKILL.md`）。添加后立刻成为新分组，可随时删除（删来源不会删磁盘文件）。路径框右侧有「📁 选择文件夹」。

两条规则：

1. **只有全局 DSH 技能库（`~/.dsh/skills`）不能停用**——安装/移除 DSH 技能要用到它。项目级 `.dsh/skills` 可以停用。
2. 清单里不显示已停用来源，也没有"默认未启用的约定来源"这类待恢复区块。要扫描别的目录，就从上方表单显式添加。

> 状态文件 `state.json` 的 `hiddenSources` 里可能残留 `mcp|…` 形态的条目 id。它们不会出现在界面上（面板只渲染实际扫描到的来源），也不影响技能扫描。

## 4. 手动添加与本地上传

**手动添加技能**：选目标（`~/.dsh/skills` 会直接被 DSH 加载）→ 名称 + 描述 + whenToUse + Markdown 正文 → 生成 `<目标>/<名称>/SKILL.md`。校验未过时提交禁用并显示第一条缺失原因。

**本地上传**，两个页签：

1. **选择文件 / 选择技能文件夹**（浏览器原生选择，文件夹可整包传）：选包含 `SKILL.md` 的目录，或单个 `.md` 文件（此时需填名称）；文本按原样写，其余二进制文件按 base64 原样落盘，附属脚本/资源一起带上。
2. **从本机路径导入**：填本机绝对路径（支持 `~`），可以是目录 / `SKILL.md` / **`.zip` 压缩包**（用系统 `tar` 解压，Windows 10+ 自带）/ 单个 `.md`。路径框右侧同样有「📁 选择文件夹」。

上传与导入完成后立即重新扫描，新条目就在列表里。

> 本扩展不通过配置文件管理 MCP：没有"上传 MCP 配置"、"写进项目约定文件"、"生成导入 JSON"这些入口。MCP 一律走 §6 的托管区块。

## 5. 技能管理动作

- **安装到 DSH**：把扫描到的任意技能复制进 DSH 技能库，默认 `~/.dsh/skills`（全局，所有项目可用），也可选某个项目的 `.dsh/skills`；可改名。写入后 DSH 会直接加载它（真机验证：装进 `~/.dsh/skills` 后该技能当场出现在模型的技能目录里）。
- **从 DSH 移除**：只删 DSH 技能库里的副本，执行器目录里的原件不动。已分析出"这个技能在 DSH 里已有副本"时标「已在 DSH」，避免重复安装。
- **安装到…**：把技能复制到指定技能库目录（与「安装到 DSH」同一套实现，目标可选）。
- **移除**：**从磁盘真删**（`fsp.rm` 递归），删前校验目标里确有 `SKILL.md`，删后复查目录是否真的消失，否则直接报错；返回 `deleted:true` 与删掉的文件数。
- **回收站**：**只读记录**——列出「删了什么、从哪删、几个文件、什么时候」。没有恢复与清空能力（`restore_trash` / `purge_trash` 不是有效 action）。

**没有备份目录**：`~/.dsh/mcp-skill-hub/backups` 不存在，结果里没有 `backup` 字段。所以"移除"是不可逆动作，界面用两步确认拦一道。

所有动作同时以工具 `mcp_skill_hub` 暴露，页面按钮、市场操作和对话工具调的是**同一套 Host 方法**（39 个 action，完整清单见 §10）。

## 6. MCP 页签（配置写层 + 状态浏览层）

本扩展**不做 MCP 协议实现、不管理连接生命周期**——连接完全委托官方 `@deepseek-ai/dsh-mcp-client`；本插件只写配置、只读状态，改动经 loader HMR 热生效，无需重启。

| 能力 | 语义 |
|---|---|
| 单一事实来源 | 每台 MCP 服务器 = profile `cordis.patch.yml` 托管区块（`# >>> mcp-skill-hub:dsh-mcp BEGIN/END`）内的一条 `@deepseek-ai/dsh-mcp-client` insert 行（`id: mcp-hub-<name>`）。写盘只重写标记之间的区间，区块外字节原样保留；0600 原子写入；写前整份重解析校验（标记不完整或行集合不一致即拒绝落盘）。 |
| 卡片列表 | 状态胶囊四态：**已连接 · N tools**（依据宿主实时工具表，即 `ctx.tools.schemas()` 按 `mcp__<server>__` 前缀过滤）/ **未连接** / **加载中**（刚写入等 HMR）/ **已停用**。卡片带传输方式、command/url 摘要与「测试 / 编辑 / 停用 / 移除」按钮。 |
| 新增 | 「添加服务器」表单（stdio：command/args/env/cwd；streamable-http：url/headers）与「粘贴 JSON 导入」（接受 `mcpServers` 风格 JSON、裸 名→配置 映射、单个 server 对象，容忍注释与尾逗号，导入前先显示解析出的条目）。 |
| 校验契约 | serverName 匹配 `[A-Za-z0-9_-]{1,32}` 且全局唯一；stdio command 单个词或绝对路径（命令名尝试宿主 PATH 解析校验可达性）；http url 必须合法 http(s)；禁止控制字符。任何一项不合法返回可读错误，**绝不写文件**。 |
| 停用 / 启用 | 停用 = 写入行级 `disabled: true`（配置原样保留，工具立即从模型目录消失）；启用 = 移除该字段。 |
| 移除 | 删除整条 insert 行（loader HMR 卸载实例并注销全部工具）。前端两步确认：第一次点击布防 3 秒，3 秒内二次点击才执行。 |
| 可用功能列表 | 「可用功能」打开该服务器的工具清单（名称 + description）：实时优先（不主动对远端发起 `tools/list`）；未连接时回缓存快照并明确标注「非实时」。 |
| 连接测试 | 一次性探针：真正 spawn（stdio）或 POST（streamable-http）执行 `initialize` + `tools/list`，报告延迟与工具数，**探完即弃**——不注册工具、不影响官方 client。错误信息对 env/headers 凭据值脱敏。 |
| 外部行迁移 | 托管区块之外的 `mcp-client` 行（包括早期 `# >>> mcp-skill-hub:dsh-connector` 标记的区块和用户手写行）会被识别为「外部行」单独展示：可**收编**（原位删除 + 规范化并入托管区块，空壳连同骨架标记一起删）或直接移除。 |

> **判断"真的连上了"只看两点**：`toolsSource` 必须是 `live`、`toolsCached` 必须为 `false`。缓存里的工具数是历史快照，不代表当前连接状态。

## 7. 市场：挑选并获取网上的技能

点顶部「市场」页签：首次进入不自动同步（由页面显式触发，配置 `scan.market.autoSync=true` 才在浏览时自动拉取）。列表是卡片式，可按名称、描述、关键词搜索；卡片右下「获取并安装」，点卡片进预览（左文件清单 + 右内容）。

市场条目**只有技能一种**，因此没有类型筛选器。同步失败的源不会静默消失，而是显示一条说明行（带失败原因）。

内置源**只有一个**：

| 源 | 类型 | 内容 |
|---|---|---|
| Anthropic 官方技能库 | `github-cdn` | 通过 jsDelivr 公共 CDN 列出仓库文件并抓取 `SKILL.md`（本机 `raw.githubusercontent.com` 被 DNS 挡掉时仍可用），默认只索引 `skills/` 前缀 |

「市场源」按钮可配置源：**添加**、**编辑**（就地改类型/仓库/分支/目录/选项，id 不变并清掉旧索引缓存）、**启用/停用**、**单独同步**、**移除**。同步按钮逐条显示 loading，只有正在跑的那条变文案，其余禁用。四种类型：

- `github-cdn`：`owner/name` + 分支，走 CDN，免本地 git
- `git`：任意 git 仓库 URL（`git clone --depth 1` 到扩展缓存后本地索引；`options.prefix` 限定子目录）
- `dir`：本机某个目录当市场（离线夹具/公司内部目录），带「📁 选择文件夹」
- `http`：一个 JSON 索引地址，格式必须是本扩展的市场格式 `{ "skills": [{ name, description, whenToUse, homepage, files: [{ path, content | url | base64 }] }] }`

获取行为：从缓存/本地目录直接复制整个技能目录；CDN/索引源按需下载该技能的文件（文本原样、二进制按字节写入）。CDN 有四个镜像顺序（`cdn.jsdelivr.net` → `gcore` → `fastly` → `statically`）；都取不到时自动用一次 `git` 浅克隆补齐（可用 `scan.market.gitFallback: false` 关掉），结果里写 `recovered` / `skipped`，不会把半个技能悄悄装出去；`SKILL.md` 取不到才中止。市场卡片会标「本机已有」，避免重复安装而不自知。

> 两个常见误配：
> 1. **`http` 源只读 `doc.skills`，且每条必须含 `SKILL.md`**，否则被静默丢弃。DSH 的**插件**索引（顶层 `plugins[]` + npm `versions`，例如 `dshopen.org/index.json`、`cdn.dsh.so/market/top-rank.json`）套不进来——同步会"成功"但 0 条。那类索引属于 DSH 官方「插件 → 发现」页，不是这里。
> 2. `github-cdn` 走 jsDelivr 的 **GitHub** 端点，**不能填 Gitee 仓库**；超大仓库还会被 jsDelivr 以 403 拒绝（`modelcontextprotocol/servers` 实测 403）。

## 8. 界面约定

本插件的界面基线，新增界面一律遵守：

- **弹框一律相对外层「设置」弹框定位**，不相对整个窗口居中。内容弹框四周各 10% 等距（React Portal 挂到 `[data-shortcut-modal="settings"][role="dialog"]`，`useLayoutEffect` 在绘制前定档，首帧就是最终位置，不闪备用样式）；确认框保持紧凑尺寸但同样在设置弹框内居中。
- **外围压暗遮罩**覆盖设置弹框区域，点遮罩即关闭本弹框且不会连带关掉设置；`Esc` 只关最内层。
- **弹框 DOM 由 React 拥有**：一律 `createPortal`，不手动 `appendChild` / `removeChild`（否则卸载会 `NotFoundError`）。
- **操作成功不做任何提示**：没有角落浮层，也没有内联「结果 ✓」横幅；成功由列表刷新自证，只有失败与异常才占用顶部横幅。
- **凡是需要填本机路径的输入框，右侧必须有「📁 选择文件夹」**：优先宿主原生选择器（`__DSH_DIRECTORY_PICKER__` → `uiWorkspace.pickDirectory()`），都不可用时退回 Chromium 目录输入框；两条路都不通则不渲染按钮，不留死控件。
- **表单控件焦点态不得抹掉边框**：`:focus` 里写 `border-color: transparent` 会让选中后的原生 select 看起来没有外框。
- **弹框内必须显式声明排版基准**：Portal 出 `.msh-root` 后插件自己的 13px 基准不再被继承，不补回来宿主字号会接管并把控件撑大到互相遮挡。
- **详情分栏**：左树 `minmax(176px, 208px)`、间距 10px，宽度优先让给正文；分栏高度收在弹框自身高度内，避免弹框与分栏同时出现滚动条。

条目详情：左侧文件树（技能显示自己的目录，文件夹默认收起，显示大小），右侧是所选文件的渲染内容 + 顶部概览（所在项目、格式、客户端、大小、是否可调用、homepage）。Markdown 可切「原文」，JSON 语法高亮，二进制只说明不假装渲染。底部只有「复制 JSON」与「关闭」——安装/移除等动作都在卡片或行的操作区完成，不在详情里重复。

## 9. 安全边界

- 技能写入目标必须来自 `list_targets`，任意路径写不进去；名称/相对路径会拒绝 `..`、分隔符和非法字符。
- 详情文件树只在该条目所属范围内活动：技能限于自己的目录；越界路径直接拒绝，`~/.dsh/credentials*` 这类文件不会被内容区读出。
- 「打开文件夹」（`reveal_path`）只接受已扫描到的技能库/项目根或技能自身目录，不是任意目录入口。
- **没有备份机制**：覆盖与移除都是直接落盘，界面上用两步确认与"删后复查"兜底。
- 密钥保护：名字像 `token/secret/password/apikey/credential/authorization/bearer/cookie` 的值在列表、详情、导出与市场条目里都被替换成隐藏标记或 `${NAME}` 占位；MCP 探针子进程环境会净化父进程凭据形状变量。
- 市场只走 `http(s)`：单文件默认 2 MB、单技能默认 12 MB、单次最多 200 个文件；`git` 源只 `--depth 1` 浅克隆到扩展自己的缓存目录，不碰项目仓库。
- 单个配置文件默认最多读 4 MiB，本机技能复制/上传默认 32 MiB、120 个文件上限；请求体上限 96 MB。
- MCP 托管区块写入前会整份重解析校验，标记不完整或行集合不一致即拒绝落盘。

## 10. 工具 action 清单（39 个）

`mcp_skill_hub`，与页面按钮共用同一套 Host 实现：

```
scan / detail / tree / tree_expand / list_targets / reveal_path
add_skill / copy_skill / import_skill / remove_skill / list_trash
add_root / remove_root
sources / add_source / remove_source / hide_source
install_to_dsh / uninstall_from_dsh / install_item
market_sources / market_add_source / market_update_source / market_remove_source
market_sync / market_browse / market_preview / market_install
mcp_servers / mcp_tools / mcp_create / mcp_import / mcp_update
mcp_enable / mcp_disable / mcp_remove / mcp_adopt / mcp_test / mcp_help
```

以下 action **不存在**，调用会得到"未知 action"或 404/410：`add_mcp`、`edit_mcp_raw`、`update_mcp`、`set_mcp_disabled`、`remove_mcp`、`copy_mcp`、`import_mcp`、`export_connector`、`restore_trash`、`purge_trash`。

> MCP 动作的服务器名参数：schema 暴露 `serverName`，分发器同时接受 `serverName` 与 `name` 两种拼法。

## 11. 安装 / 更新

```powershell
# 在本仓库目录（含 package.json + cordis.patch.yml）
dsh plugin --profile <profile> add <此目录的绝对路径>
```

或在对话里让助手用 `plugin_manager` 的 `install_bundle` 指向本目录。装完刷新页面即可在「设置 → 扩展中心」看到入口。本机当前是 junction link：`~/.dsh/profiles/desktop/node_modules/@local/mcp-skill-hub` → 本目录，所以改宿主代码后需要 `set_plugin` 关/开一次重新激活（客户端改动刷新页面即可）。

可选配置（改 profile 的 `cordis.patch.yml` 里这一行的 `config`）：

```yaml
- insert:
    - id: mcp-skill-hub
      name: '@local/mcp-skill-hub'
      config:
        scan:
          extraRoots: ['D:\\repos\\some-project']   # 额外的项目目录
          skillDirs: [{ rel: '.myagent/skills', label: 'MyAgent 技能' }]
          maxFileBytes: 8388608
          copyMaxBytes: 67108864
          market:
            sources: [{ id: 'my-market', kind: 'github-cdn', repo: 'owner/repo', ref: 'main', options: { prefix: 'skills/' } }]
            autoSync: false        # true = 浏览市场时自动同步未同步的源
            timeoutMs: 20000       # 单个市场请求超时
            maxFileBytes: 2097152  # 单个市场文件上限
            maxItemBytes: 12582912 # 单个技能（含附属文件）总量上限
            gitBinary: git
            gitFallback: true      # CDN 取不到时用 git 浅克隆补齐（默认开）
```

`scan.mcpFiles` 无效（代码里没有读取点）。插件未声明 `Config` schema，配置行按上表形状自行约束。

市场缓存与索引在 `~/.dsh/mcp-skill-hub/market/<源id>/`（`index.json` + `meta.json` + 已下载的 `SKILL.md`）；市场源列表与扫描路径配置存在 `~/.dsh/mcp-skill-hub/state.json`，改配置文件不动它，删缓存目录不影响本机条目。

## 12. 自检与测试

```powershell
npm run check   # 语法 + 组件引用 + t 声明 + 双语文案/占位符 + 主题令牌/焦点/角落浮层 + 弹框档位与开关对称
npm test        # 58 项
```

分布（逐文件实测）：Host 17 / Client 11 / 交互 13 / MCP 17 = 58。联网用例 `built-in GitHub CDN source really lists public skills` 在无网络时明确跳过；受限沙箱里探针用例自动跳过，真握手已在 DSH 宿主内真机验证。运行方式：`node --test --experimental-test-isolation=none`（沙箱禁止子进程时避免 `spawn EPERM`）。

静态守卫都用"临时注入缺陷"反向验证过真的会失败：焦点抹边框、角落浮层回归、弹框退回 `sm/md/lg`、组件漏声明 `t`（以上四条是 `npm run check` 里的构建期断言）。

「卡片按钮把 DOM 事件当业务对象传」这一类不是静态守卫能看出来的，由交互用例守住：`mcp card actions pass the server, not the click event` 会真的点一遍五个动作并断言宿主收到的服务器名正确、确认框正文确实渲染出来。

界面约定（§8）对应的守卫：`tools/check-modals.mjs`（弹框档位必须相对设置弹框、开/关对称、按钮无配色）、`tools/check-styles.mjs`（主题令牌、焦点不抹边框、无角落浮层）、`tools/check-components.mjs`（组件引用完整、使用 `t(...)` 的组件必须声明 `t`）。

**视觉验证边界**：没有浏览器控制能力时，插件规范禁止用模拟渲染或截图脚本代替真实页面。因此 §8 的弹框档位、遮罩层次、分栏宽度**只能由你在页面上确认**；能机械验证的是盒模型与尺寸声明、令牌来源、审计与用例全绿。
