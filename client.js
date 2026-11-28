/**
 * @local/mcp-skill-hub — Client half.
 *
 * Settings page with two tabs:
 *   本机  — the machine-wide inventory, in list or card view, detail opens a
 *           left file tree + right rendered content pane;
 *   市场  — configurable sources (GitHub CDN, git, local folder,
 *           JSON index), browsed as cards, installed into any discovered target.
 * Everything goes through the Host route the agent tool also uses. Colours come
 * from the host theme tokens; no Harness client package is imported.
 */

window.__ModuleLoader__.load({
  id: '@local/mcp-skill-hub',
  factory(require) {
    const React = require('react')
    const { createPortal } = require('react-dom')
    const h = React.createElement
    const { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback } = React

    const NS = 'mcpSkillHub'
    const CLIENT_ID = '@local/mcp-skill-hub'
    const VIEW_KEY = 'mcp-skill-hub:view'
    /** The scan-path dialog remembers its own card/row choice, independent of the main list. */
    const SCAN_VIEW_KEY = 'mcp-skill-hub:scan-view'

    const ZH = {
      sectionTitle: '扩展中心',
      title: '扩展中心',
      intro: '扫描本机所有项目（DSH 工作区 + 自定义目录 + 全局用户目录）里的技能：查看、检索、手动添加、本地上传、跨项目复制，或从可配置的市场里挑选获取。',
      tabLocal: '技能',
      tabMarket: '市场',
      scan: '重新扫描',
      addSkill: '手动添加技能',
      upload: '本地上传',
      trash: '回收站 / 备份',
      roots: '扫描范围',
      sources: '市场源',
      search: '搜索名称、描述或路径',
      all: '全部',
      kindSkill: '技能',
      scopeAll: '所有范围',
      empty: '没有匹配的条目。',
      noScan: '尚未扫描。',
      scanning: '正在扫描本机…',
      busy: '处理中…',
      loading: '加载中…',
      projects: '项目',
      skillCount: '技能',
      fileCount: '配置文件',
      liveCount: '模型可调用',
      viewList: '列表',
      viewCards: '卡片',
      detail: '详情',
      copyTo: '复制到…',
      remove: '移除',
      close: '关闭',
      submit: '写入',
      install: '获取并安装',
      cancel: '取消',
      overwrite: '已存在则覆盖（原内容先备份）',
      target: '写入目标',
      chooseTarget: '请选择写入目标',
      name: '名称',
      installSubtitle: '把该技能复制到技能库，新会话即可调用',
      installDialogTitle: '安装技能',
      installDescExpand: '展开详情',
      installDescCollapse: '收起详情',
      installPathLabel: '存放路径',
      openFolder: '打开文件夹',
      installNameLabel: '技能名称',
      installWrite: '写入安装',
      description: '描述',
      whenToUse: '何时使用（whenToUse）',
      body: '技能正文（SKILL.md 正文，Markdown）',
      url: '服务 URL',
      entryJson: '条目 JSON',
      fileText: '所在文件全文',
      skillMd: 'SKILL.md 内容',
      files: '文件',
      tree: '文件树',
      content: '内容',
      raw: '原文',
      rendered: '渲染',
      selectFile: '在左侧选择文件',
      folderNode: '目录：展开后选择里面的文件',
      binaryNode: '二进制文件：不预览内容，安装 / 复制时会原样带上',
      summaryBlock: '概览',
      flagReadOnly: '只读来源',
      flagSecrets: '值已隐藏',
      flagLive: '模型可调用',
      flagOffline: '未进模型目录',
      flagInstalled: '本机已有',
      failed: '失败',
      copyJson: '复制 JSON',
      copied: '已复制',
      uploadPickFiles: '选择文件',
      uploadPickDir: '选择技能文件夹',
      uploadKind: '上传内容',
      uploadSkill: '技能（含 SKILL.md 的文件夹，或单个 .md）',
      uploadPath: '从本机路径导入',
      uploadPathHint: '技能：目录 / SKILL.md / .zip 压缩包，或单个 .md 文件',
      selectedFiles: '已选文件',
      trashEmpty: '还没有移除记录。',
      trashHistoryOnly: '这里只记录「移除了什么、从哪移除、什么时候」；技能移除是从磁盘直接删除，没有可恢复的副本。',
      trashNotRestorable: '技能的移除是终态：不做恢复，也不做清空。',
      flagDeleted: '已从磁盘删除',
      removeFilesCount: '个文件',
      refresh: '刷新',
      backups: '最近的配置文件备份',
      rootsTitle: '扫描范围',
      rootsIntro: 'DSH 工作区会自动纳入；下面是手动加入的目录（每个目录都按同样的约定扫描）。',
      rootPath: '目录路径（本机绝对路径，支持 ~）',
      rootLabel: '显示名（可选）',
      addRoot: '添加目录',
      removeRoot: '移出扫描',
      configRoots: '由配置行 scan.extraRoots 提供（改 cordis.patch.yml）',
      notices: '读取异常',
      sort: '排序',
      sortScope: '按范围',
      sortName: '按名称',
      sortTime: '按修改时间',
      hintAddSkill: '写入 <目标>/<技能名>/SKILL.md；写到 ~/.dsh/skills 或项目的 .dsh/skills 会被 DSH 直接加载。',
      skillNameHint: '留空则用目录名 / frontmatter 里的 name',
      removeSkillHint: '技能目录会移入扩展自己的回收站（~/.dsh/mcp-skill-hub/trash），可在“回收站 / 备份”里恢复到原位置。',
      dash: '—',
      marketIntro: '市场源可配置：GitHub 仓库（走 jsDelivr 公共 CDN）、git 克隆、本机目录、以及任意 JSON 索引地址。首次进入会自动同步已启用的源。',
      groupTitle: '本地来源',
      groupIntro: '每个来源是一组技能；点开卡片只看该来源的内容。来源清单可在「配置扫描路径」里增删或停用。',
      groupSkills: '个技能',
      groupEmpty: '空',
      groupBack: '返回来源',
      groupOf: '来源',
      groupHidden: '已停用',
      groupCustom: '自定义',
      groupBuiltin: '约定发现',
      groupDsh: 'DSH 技能库',
      groupReadOnly: '只读',
      groupMissing: '项目目录缺失',
      sourcesConfig: '配置扫描路径',
      sourcesIntro: '内置约定来源（各家 agent 的技能目录）可以停用；也可以添加任意本机路径：技能目录（内含 <name>/SKILL.md）。',
      sourcesSupport: '已纳入扫描的来源',
      sourcesSupportHint: '这些路径正在被扫描：卡片看全貌，列表看密度，两种视图都能直接停用、恢复或删除。',
      sourcesAddTitle: '添加一个来源',
      sourcesAddHint: '填本机路径即可：技能目录要含 <name>/SKILL.md。',
      scanViews: '视图',
      viewCard: '卡片',
      viewRow: '列表',
      sourceCardOpen: '看内容',
      sourceCardPath: '路径',
      sourceCardCount: '条目',
      sourceCardScope: '范围',
      sourceCardState: '状态',
      sourceStateOn: '扫描中',
      sourceStateOff: '已停用',
      sourceStateMissing: '路径不存在',
      sourceEnable: '恢复扫描',
      sourceDisable: '停用扫描',
      sourceDelete: '删除来源',
      sourceDeleteHint: '只从扫描清单里移除，磁盘上的文件不会被动。',
      sourceFixed: '内置',
      sourceEmptyList: '还没有自定义来源；在下面添加一条即可。',
      sourceAddPath: '本机路径',
      sourceAddLabel: '分组显示名称（可选）',
      sourceAddLabelPlaceholder: '我的技能目录',
      sourceAddBtn: '添加来源',
      sourceReset: '重置',
      pickFolder: '选择文件夹',
      pickerUnavailable: '当前环境没有可用的文件夹选择器，请手工粘贴路径',
      sourcesAddDefaultHint: '默认仅扫描全局用户库 ~/.dsh/skills，其他目录需手动添加',
      sourcesTotal: '共 {n} 个来源',
      sourcesConfigFooter: '只列出正在扫描的来源。停用只是不再扫描，磁盘上的文件不会被动。',
      sourceHide: '停用',
      sourceShow: '恢复扫描',
      sourceRemoveBtn: '删除来源',
      sourceNeverScanned: '停用只是不再扫描，磁盘上的文件不会被动。',
      installDsh: '安装到 DSH',
      uninstallDsh: '从 DSH 移除',
      installedDsh: '已在 DSH',
      installTo: '安装到…',
      installHintSkill: '把该技能复制到 DSH 技能库（默认 ~/.dsh/skills）；DSH 会直接加载，新会话即可调用。',
      uninstallHintSkill: '把这个技能目录从磁盘删除（不可恢复）；只删这一份，别处的同名副本不动。',
      noTargets: '没有可写目标：请先在「配置扫描路径」里添加一个目录，或打开一个项目。',
      errTarget: '请选择写入目标',
      removeConfirmTitle: '确认移除',
      removeAskSkill: '移除技能「{name}」？',
      removeSkillEffect: '技能目录及其全部文件会从磁盘直接删除，不可恢复；回收站里只留一条移除记录。',
      removedSkillOk: '已从磁盘删除技能',
      errNameRequired: '名称必填',
      errNameChars: '名称不能含路径分隔符，也不能以 . 开头',
      errDescriptionRequired: '描述必填（它会进入模型的技能目录）',
      descriptionPlaceholder: '一句话说清这个技能做什么',
      whenToUseHint: '可选：什么情况下该用它，会写进 frontmatter 的 whenToUse',
      bodyHint: 'Markdown 正文；标题与列表都会原样写入 SKILL.md',
      skillFilePreview: '将写入 <目标>/<技能名>/SKILL.md，frontmatter 自动带上 name 与 description',
      removeNotGone: '移除后重新扫描仍然存在，这一条没有真正删掉',
      removeRemainingNote: '同名条目仍存在于 {n} 处：',
      readyToWrite: '校验通过，可以写入',
      marketSync: '同步',
      marketSyncAll: '同步全部',
      marketSyncing: '正在同步市场源…',
      marketSyncBusy: '同步中…',
      marketEmpty: '市场里还没有内容：请同步，或添加可用的源。',
      marketCount: '条目',
      marketSourceAdd: '添加市场源',
      marketSourceKind: '类型',
      marketSourceLabel: '显示名',
      marketSourceUrl: '地址 / 索引 URL',
      marketSourceRepo: '仓库 owner/name',
      marketSourceRef: '分支或标签',
      marketSourcePath: '本机目录',
      marketSourceOptions: '选项 JSON（prefix、maxSkills、limit、homepage）',
      marketSourceAddBtn: '添加源',
      marketSourceEdit: '编辑',
      marketSourceEditTitle: '编辑市场源',
      marketSourceSave: '保存修改',
      marketSourceCancelEdit: '取消编辑',
      marketSourceConfigLocked: '这个源由配置行 scan.market.sources 提供，请在 cordis.patch.yml 里改（配置行优先于本页的修改）',
      marketSourceRemove: '移除',
      marketSourceEnable: '启用',
      marketSourceDisable: '停用',
      marketSourceState: '状态',
      marketStatusNever: '未同步',
      marketStatusOk: '正常',
      marketStatusError: '失败',
      marketInstallHint: '选择装到哪里：技能写入某个技能库目录（DSH 用户库 / 项目的 .dsh/skills 等）。',
      marketPreviewTitle: '市场条目',
      marketWillWrite: '将写入',
      approxTokens: '约 token',
      noContent: '没有可显示的内容',

      // ---- MCP 页签 ----
      tabMcp: 'MCP',
      mcpIntro: '管理 DSH 连接的 MCP 服务器：新增（表单或粘贴 JSON）、启停、移除、查看可用功能。连接生命周期由官方 @deepseek-ai/dsh-mcp-client 负责，本页只写配置与读状态；改动通过 loader HMR 热生效，无需重启。',
      mcpStatsServers: '服务器',
      mcpStatsConnected: '已连接',
      mcpStatsTools: '工具',
      mcpAdd: '添加服务器',
      mcpImport: '粘贴 JSON 导入',
      mcpRefresh: '刷新',
      mcpRefreshBusy: '刷新中…',
      mcpEnable: '启用',
      mcpDisable: '停用',
      mcpTest: '测试',
      mcpTesting: '测试中…',
      mcpEdit: '编辑',
      mcpRemove: '移除',
      mcpAdopt: '收编',
      mcpToolsOf: '可用功能',
      mcpToolsNone: '没有注册任何工具',
      mcpToolsCached: '缓存快照（非实时）',
      mcpToolsLive: '实时',
      mcpToolsExpand: '展开功能列表',
      mcpToolsCollapse: '收起功能列表',
      mcpStatusConnected: '已连接',
      mcpStatusFailed: '未连接',
      mcpStatusLoading: '加载中',
      mcpStatusDisabled: '已停用',
      mcpStatusUnknown: '未知',
      mcpFormTitle: '添加 MCP 服务器',
      mcpFormName: 'serverName（[A-Za-z0-9_-]{1,32}）',
      mcpFormTransport: '传输方式',
      mcpFormCommand: '启动命令（单个词或绝对路径）',
      mcpFormArgs: '参数（每行一个）',
      mcpFormEnv: '环境变量（每行 KEY=VALUE）',
      mcpFormCwd: '工作目录（可选）',
      mcpFormUrl: 'URL（http/https）',
      mcpFormHeaders: '请求头（每行 KEY: VALUE）',
      mcpFormFailStartup: '启动失败时使挂载报错（failOnStartupError）',
      mcpFormSubmit: '写入配置',
      mcpFormNameRequired: 'serverName 必填，且只能含字母数字 _ -（≤32 字符）',
      mcpFormCommandRequired: 'stdio 必须填启动命令',
      mcpFormUrlRequired: 'streamable-http 必须填 URL（http/https）',
      mcpFormOk: '校验通过，可以写入',
      mcpImportTitle: '粘贴 mcpServers JSON 导入',
      mcpImportPlaceholder: '{ "mcpServers": { "my-server": { "command": "npx", "args": ["-y", "pkg"] } } }\n也接受裸 { 名: 配置 } 映射或单个 server 对象',
      mcpImportOverwrite: '同名服务器覆盖（否则跳过并提示）',
      mcpImportParse: '解析条目',
      mcpImportSubmit: '导入所选',
      mcpImportNoEntries: '没有解析出任何条目',
      mcpEditTitle: '编辑 MCP 服务器',
      mcpRemoveTitle: '从 DSH 连接器移除',
      mcpRemoveAsk: '移除 MCP 服务器「{name}」？',
      mcpRemoveEffect: '会删除 profile 补丁里的整条 loader 条目：官方 client 实例被卸载，它的全部 mcp__<name>__* 工具从模型目录消失。配置不会保留（如需保留请改用「停用」）。',
      mcpRemoveAgain: '再点一次确认移除',
      mcpRemoveArmed: '3 秒内再次点击才会执行',
      mcpDisableEffect: '停用 = 写入行级 disabled: true：配置原样保留，工具立即从模型目录消失；启用即恢复。',
      mcpTestResult: '测试结果',
      mcpTestOk: '握手成功 · {n} 个工具 · {ms}ms',
      mcpTestFail: '测试失败',
      mcpTestNote: '独立探针（initialize + tools/list），探完即弃：不影响官方 client 的连接。',
      mcpExternalTitle: '托管区块之外的遗留行',
      mcpExternalIntro: '这些 mcp-client 行不在统一托管区块内（早期遗留区块或手工添加）。可收编进托管区块后统一管理，或直接从补丁文件删除。',
      mcpPatchFile: '配置文件',
      mcpStatusNote: '状态说明',
      mcpServerToolsTitle: '服务器功能列表',
      mcpCountEntries: '{n} 个条目',
      mcpImportResults: '导入结果',
      mcpImportOk: '已写入',
      mcpImportSkip: '跳过',
    }

    const EN = {
      sectionTitle: 'Extension Center',
      title: 'Extension Center',
      intro:
        'Scans every project on this machine (DSH workspaces, added folders, the global home) for skills: browse, search, add by hand, upload from disk, copy across projects, or fetch from a configurable market.',
      tabLocal: 'Skills',
      tabMarket: 'Market',
      scan: 'Rescan',
      addSkill: 'Add skill',
      upload: 'Upload',
      trash: 'Trash / backups',
      roots: 'Scan scope',
      sources: 'Market sources',
      search: 'Search name, description or path',
      all: 'All',
      kindSkill: 'Skills',
      scopeAll: 'Every scope',
      empty: 'Nothing matches.',
      noScan: 'Not scanned yet.',
      scanning: 'Scanning this machine…',
      busy: 'Working…',
      loading: 'Loading…',
      projects: 'Projects',
      skillCount: 'Skills',
      fileCount: 'Config files',
      liveCount: 'Callable by the model',
      viewList: 'List',
      viewCards: 'Cards',
      detail: 'Details',
      copyTo: 'Copy to…',
      remove: 'Remove',
      close: 'Close',
      submit: 'Write',
      install: 'Fetch & install',
      cancel: 'Cancel',
      overwrite: 'Overwrite if present (back up first)',
      target: 'Write target',
      chooseTarget: 'Choose a write target',
      name: 'Name',
      installSubtitle: 'Copies the skill into the library; callable from the next session',
      installDialogTitle: 'Install skill',
      installDescExpand: 'Details',
      installDescCollapse: 'Hide details',
      installPathLabel: 'Destination',
      openFolder: 'Open folder',
      installNameLabel: 'Skill name',
      installWrite: 'Install',
      description: 'Description',
      whenToUse: 'When to use (whenToUse)',
      body: 'Skill body (SKILL.md body, Markdown)',
      url: 'Server URL',
      entryJson: 'Entry JSON',
      fileText: 'Whole file',
      skillMd: 'SKILL.md content',
      files: 'Files',
      tree: 'File tree',
      content: 'Content',
      raw: 'Raw',
      rendered: 'Rendered',
      selectFile: 'Pick a file on the left',
      folderNode: 'Folder: expand it and pick a file',
      binaryNode: 'Binary file: no preview, copied as-is',
      summaryBlock: 'Overview',
      flagReadOnly: 'read-only source',
      flagSecrets: 'values hidden',
      flagLive: 'callable by the model',
      flagOffline: 'not in the model catalog',
      flagInstalled: 'already local',
      failed: 'Failed',
      copyJson: 'Copy JSON',
      copied: 'Copied',
      uploadPickFiles: 'Pick files',
      uploadPickDir: 'Pick skill folder',
      uploadKind: 'Uploading',
      uploadSkill: 'Skill (folder with SKILL.md, or one .md)',
      uploadPath: 'Import from a local path',
      uploadPathHint: 'Skill: folder / SKILL.md / .zip, or one .md file.',
      selectedFiles: 'Selected files',
      trashEmpty: 'Nothing has been removed yet.',
      trashHistoryOnly: 'This list only records what was removed, from where, and when. Skill removal deletes from disk, so there is no copy to put back.',
      trashNotRestorable: 'Removal is final for skills: nothing to restore, nothing to empty.',
      flagDeleted: 'deleted from disk',
      removeFilesCount: 'files',
      refresh: 'Refresh',
      backups: 'Recent config backups',
      rootsTitle: 'Scan scope',
      rootsIntro: 'DSH workspaces are always included. Folders added below are scanned with the same conventions.',
      rootPath: 'Folder path (absolute, ~ allowed)',
      rootLabel: 'Display name (optional)',
      addRoot: 'Add folder',
      removeRoot: 'Remove from scan',
      configRoots: 'Provided by row config scan.extraRoots (edit cordis.patch.yml)',
      notices: 'Read problems',
      sort: 'Sort',
      sortScope: 'By scope',
      sortName: 'By name',
      sortTime: 'By modified time',
      hintAddSkill: 'Writes <target>/<name>/SKILL.md. A skill in ~/.dsh/skills or <project>/.dsh/skills is loaded by DSH itself.',
      skillNameHint: 'Leave empty to use the folder name or the frontmatter name',
      removeSkillHint: 'The skill folder moves into the hub’s trash (~/.dsh/mcp-skill-hub/trash) and can be restored to its original place.',
      dash: '—',
      marketIntro:
        'Sources are configurable: GitHub repos through the public jsDelivr CDN, git clones, a local folder, or any JSON index URL. Enabled sources sync the first time you open the tab.',
      groupTitle: 'Local sources',
      groupIntro: 'Each source is one group of skills. Open a card to see only that group; manage the list under “Configure scan paths”.',
      groupSkills: 'skills',
      groupEmpty: 'empty',
      groupBack: 'Back to sources',
      groupOf: 'Source',
      groupHidden: 'silenced',
      groupCustom: 'custom',
      groupBuiltin: 'by convention',
      groupDsh: 'DSH library',
      groupReadOnly: 'read-only',
      groupMissing: 'project folder missing',
      sourcesConfig: 'Configure scan paths',
      sourcesIntro:
        'Built-in convention sources (each agent’s skill folders) can be silenced. You can also add any local path: a skills folder (containing <name>/SKILL.md).',
      sourcesSupport: 'Sources being scanned',
      sourcesSupportHint:
        'These paths are scanned right now: cards show the whole picture, rows stay compact, and both views can silence, restore or delete directly.',
      sourcesAddTitle: 'Add a source',
      sourcesAddHint:
        'Any local path works: a skills folder must contain <name>/SKILL.md.',
      scanViews: 'View',
      viewCard: 'Cards',
      viewRow: 'Rows',
      sourceCardOpen: 'Open',
      sourceCardPath: 'Path',
      sourceCardCount: 'Entries',
      sourceCardScope: 'Scope',
      sourceCardState: 'State',
      sourceStateOn: 'scanning',
      sourceStateOff: 'silenced',
      sourceStateMissing: 'path missing',
      sourceEnable: 'Scan again',
      sourceDisable: 'Silence',
      sourceDelete: 'Remove',
      sourceDeleteHint: 'Only drops it from the scan list; nothing on disk is touched.',
      sourceFixed: 'built-in',
      sourceEmptyList: 'No custom sources yet — add one below.',
      sourceAddPath: 'Local path',
      sourceAddLabel: 'Group label (optional)',
      sourceAddLabelPlaceholder: 'My skills folder',
      sourceAddBtn: 'Add source',
      sourceReset: 'Reset',
      pickFolder: 'Choose folder',
      pickerUnavailable: 'No folder picker in this environment — paste the path manually',
      sourcesAddDefaultHint: 'Only the global user library ~/.dsh/skills is scanned by default; add any other path here',
      sourcesTotal: '{n} sources total',
      sourcesConfigFooter: 'Only sources being scanned are listed. Silencing never touches files on disk.',
      sourceHide: 'Silence',
      sourceShow: 'Scan again',
      sourceRemoveBtn: 'Remove source',
      sourceNeverScanned: 'Silencing only stops scanning; nothing on disk is touched.',
      installDsh: 'Install into DSH',
      uninstallDsh: 'Remove from DSH',
      installedDsh: 'already in DSH',
      installTo: 'Install to…',
      installHintSkill: 'Copies the skill into the DSH skill library (default ~/.dsh/skills). DSH loads it directly; new sessions can call it.',
      uninstallHintSkill: 'Deletes this skill folder from disk (not restorable). Only this copy goes; same-named copies elsewhere stay.',
      noTargets: 'No writable target: add a folder under “Configure scan paths”, or open a project.',
      errTarget: 'Choose a write target',
      removeConfirmTitle: 'Remove this?',
      removeAskSkill: 'Remove skill “{name}”?',
      removeSkillEffect: 'The skill folder and all its files are deleted from disk for good; the trash keeps only a removal record.',
      removedSkillOk: 'Skill deleted from disk',
      errNameRequired: 'Name is required',
      errNameChars: 'The name may not contain path separators or start with “.”',
      errDescriptionRequired: 'Description is required (it enters the model’s skill catalog)',
      descriptionPlaceholder: 'One line on what this skill does',
      whenToUseHint: 'Optional: when to use it; stored as frontmatter whenToUse',
      bodyHint: 'Markdown body; headings and lists are written into SKILL.md as-is',
      skillFilePreview: 'Writes <target>/<name>/SKILL.md, with name and description filled into the frontmatter',
      removeNotGone: 'The entry is still present after a rescan; it was not really removed',
      removeRemainingNote: 'The same name still exists in {n} place(s):',
      readyToWrite: 'Validation passed, ready to write',
      marketSync: 'Sync',
      marketSyncAll: 'Sync all',
      marketSyncing: 'Syncing market sources…',
      marketSyncBusy: 'Syncing…',
      marketEmpty: 'Nothing in the market yet: sync, or add a working source.',
      marketCount: 'items',
      marketSourceAdd: 'Add market source',
      marketSourceKind: 'Kind',
      marketSourceLabel: 'Display name',
      marketSourceUrl: 'URL / index',
      marketSourceRepo: 'Repository owner/name',
      marketSourceRef: 'Branch or tag',
      marketSourcePath: 'Local folder',
      marketSourceOptions: 'Options JSON (prefix, maxSkills, limit, homepage)',
      marketSourceAddBtn: 'Add source',
      marketSourceEdit: 'Edit',
      marketSourceEditTitle: 'Edit market source',
      marketSourceSave: 'Save changes',
      marketSourceCancelEdit: 'Cancel edit',
      marketSourceConfigLocked: 'This source comes from the config row scan.market.sources — edit cordis.patch.yml instead (config wins over what this page writes)',
      marketSourceRemove: 'Remove',
      marketSourceEnable: 'Enable',
      marketSourceDisable: 'Disable',
      marketSourceState: 'State',
      marketStatusNever: 'never synced',
      marketStatusOk: 'ok',
      marketStatusError: 'failed',
      marketInstallHint: 'Choose where it lands: skills go into a skill library (DSH user library, a project’s .dsh/skills …).',
      marketPreviewTitle: 'Market item',
      marketWillWrite: 'Will write to',
      approxTokens: '~tokens',
      noContent: 'Nothing to show',

      // ---- MCP tab ----
      tabMcp: 'MCP',
      mcpIntro: 'Manage the MCP servers DSH connects to: add by form or pasted JSON, enable/disable, remove, inspect tools. Connections stay owned by the official @deepseek-ai/dsh-mcp-client; this page only writes config and reads status. Changes apply hot through loader HMR — no restart needed.',
      mcpStatsServers: 'servers',
      mcpStatsConnected: 'connected',
      mcpStatsTools: 'tools',
      mcpAdd: 'Add server',
      mcpImport: 'Paste JSON',
      mcpRefresh: 'Refresh',
      mcpRefreshBusy: 'Refreshing…',
      mcpEnable: 'Enable',
      mcpDisable: 'Disable',
      mcpTest: 'Test',
      mcpTesting: 'Testing…',
      mcpEdit: 'Edit',
      mcpRemove: 'Remove',
      mcpAdopt: 'Adopt',
      mcpToolsOf: 'Tools',
      mcpToolsNone: 'No tools registered',
      mcpToolsCached: 'cached snapshot (not live)',
      mcpToolsLive: 'live',
      mcpToolsExpand: 'Show tool list',
      mcpToolsCollapse: 'Hide tool list',
      mcpStatusConnected: 'Connected',
      mcpStatusFailed: 'Not connected',
      mcpStatusLoading: 'Loading',
      mcpStatusDisabled: 'Disabled',
      mcpStatusUnknown: 'Unknown',
      mcpFormTitle: 'Add MCP server',
      mcpFormName: 'serverName ([A-Za-z0-9_-]{1,32})',
      mcpFormTransport: 'Transport',
      mcpFormCommand: 'Command (single word or absolute path)',
      mcpFormArgs: 'Args (one per line)',
      mcpFormEnv: 'Env (KEY=VALUE per line)',
      mcpFormCwd: 'Working directory (optional)',
      mcpFormUrl: 'URL (http/https)',
      mcpFormHeaders: 'Headers (KEY: VALUE per line)',
      mcpFormFailStartup: 'Fail mount on startup error (failOnStartupError)',
      mcpFormSubmit: 'Write config',
      mcpFormNameRequired: 'serverName is required: letters, digits, _ and - only (max 32 chars)',
      mcpFormCommandRequired: 'stdio requires a command',
      mcpFormUrlRequired: 'streamable-http requires an http(s) URL',
      mcpFormOk: 'Valid — ready to write',
      mcpImportTitle: 'Paste mcpServers JSON',
      mcpImportPlaceholder: '{ "mcpServers": { "my-server": { "command": "npx", "args": ["-y", "pkg"] } } }\nA bare { name: config } map or a single server object also works',
      mcpImportOverwrite: 'Overwrite same-name servers (otherwise skip with a note)',
      mcpImportParse: 'Entries parsed',
      mcpImportSubmit: 'Import',
      mcpImportNoEntries: 'No entries recognized',
      mcpEditTitle: 'Edit MCP server',
      mcpRemoveTitle: 'Remove from DSH connector',
      mcpRemoveAsk: 'Remove MCP server “{name}”?',
      mcpRemoveEffect: 'This deletes the whole loader entry from the profile patch: the official client instance is unloaded and every mcp__<name>__* tool disappears from the model catalog. Config is not kept (use “Disable” to keep it).',
      mcpRemoveAgain: 'Click again to confirm removal',
      mcpRemoveArmed: 'second click within 3s executes it',
      mcpDisableEffect: 'Disable writes row-level disabled: true: the config is kept verbatim, tools vanish from the model catalog; enable restores them.',
      mcpTestResult: 'Probe result',
      mcpTestOk: 'Handshake ok · {n} tools · {ms}ms',
      mcpTestFail: 'Probe failed',
      mcpTestNote: 'One-shot probe (initialize + tools/list), discarded afterwards: never touches the official client connection.',
      mcpExternalTitle: 'Rows outside the managed block',
      mcpExternalIntro: 'These mcp-client rows live outside the managed block (an earlier legacy block, or hand-written). Adopt them into the managed block, or delete them from the patch file.',
      mcpPatchFile: 'Patch file',
      mcpStatusNote: 'Status',
      mcpServerToolsTitle: 'Server tools',
      mcpCountEntries: '{n} entries',
      mcpImportResults: 'Import results',
      mcpImportOk: 'written',
      mcpImportSkip: 'skipped',
    }

    /** Drop line and block comments plus trailing commas so hand-written JSON parses. */
    function stripJsonc(text) {
      const src = String(text || '')
      let out = ''
      let inString = false
      let i = 0
      while (i < src.length) {
        const c = src[i]
        const d = src[i + 1]
        if (inString) {
          if (c === '\\') {
            out += c + (d === undefined ? '' : d)
            i += 2
            continue
          }
          if (c === '"') inString = false
          out += c
          i += 1
          continue
        }
        if (c === '"') {
          inString = true
          out += c
          i += 1
          continue
        }
        if (c === '/' && d === '/') {
          while (i < src.length && src[i] !== '\n') i += 1
          continue
        }
        if (c === '/' && d === '*') {
          i += 2
          while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1
          i += 2
          continue
        }
        out += c
        i += 1
      }
      return out.replace(/^\uFEFF/, '').replace(/,(\s*[}\]])/g, '$1')
    }

    /* --------------------------- host route --------------------------- */

    const API = (() => {
      try {
        const base = (typeof document !== 'undefined' && document.baseURI) || (typeof location !== 'undefined' ? location.href : '/')
        return new URL('mcp-skill-hub/api', new URL('.', base)).pathname.replace(/\/+$/, '')
      } catch {
        return '/mcp-skill-hub/api'
      }
    })()

    async function call(path, options) {
      let response
      try {
        response = await fetch(API + path, options)
      } catch (caught) {
        throw new Error('请求本机扩展失败：' + String((caught && caught.message) || caught))
      }
      let payload
      try {
        payload = await response.json()
      } catch {
        throw new Error('扩展返回了无法解析的内容（HTTP ' + response.status + '）')
      }
      if (!payload || payload.ok !== true) {
        const error = new Error((payload && payload.error) || 'HTTP ' + response.status)
        error.status = response.status
        throw error
      }
      return payload.data
    }

    const get = (path) => call(path, { method: 'GET', headers: { Accept: 'application/json' } })
    const post = (path, body) =>
      call(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(body || {}),
      })

    /* --------------------------- helpers --------------------------- */

    function formatBytes(value) {
      const n = Number(value)
      if (!Number.isFinite(n) || n < 0) return '-'
      if (n < 1024) return n + ' B'
      if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
      return (n / 1024 / 1024).toFixed(1) + ' MB'
    }

    function formatTime(ms) {
      const n = Number(ms)
      if (!Number.isFinite(n) || n <= 0) return '-'
      try {
        return new Date(n).toLocaleString()
      } catch {
        return '-'
      }
    }

    /** Deterministic avatar for a card: the initial letter, coloured by theme tokens. */
    function avatarFor(name) {
      const label = String(name || '').trim()
      // Only the letter is derived from the name; colouring stays inside theme
      // tokens so light and dark both keep their contrast.
      return {
        letter: (label.charAt(0) || '?').toUpperCase(),
        background: 'var(--dsw-alias-bg-layer-2)',
        color: 'var(--dsw-alias-label-primary)',
      }
    }

    function fileToBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const bytes = new Uint8Array(reader.result)
          let text = ''
          const chunk = 0x8000
          for (let i = 0; i < bytes.length; i += chunk) {
            text += String.fromCharCode.apply(null, Array.prototype.slice.call(bytes.subarray(i, i + chunk)))
          }
          resolve(btoa(text))
        }
        reader.onerror = () => reject(new Error('读取文件失败：' + file.name))
        reader.readAsArrayBuffer(file)
      })
    }

    const TEXTUAL = /\.(md|mdx|markdown|json|jsonc|txt|ya?ml|toml|js|mjs|cjs|ts|tsx|jsx|py|sh|ps1|css|html|xml|csv|tsv)$/i

    /** Flat node/file lists become a nested tree the pane can fold. */
    function buildTree(entries) {
      const root = { rel: '', name: '', dir: true, children: new Map() }
      const ensureDir = (parent, rel, name, meta) => {
        const existing = parent.children.get(name)
        if (existing && existing.dir) {
          if (meta && meta.exists !== undefined) existing.exists = meta.exists
          return existing
        }
        const node = { rel, name, dir: true, children: new Map(), files: [], exists: meta && meta.exists !== undefined ? meta.exists : true }
        parent.children.set(name, node)
        return node
      }
      const putFrom = (node, entry) => {
        const parts = String(entry.rel === undefined && entry.path !== undefined ? entry.path : entry.rel || '')
          .split('/')
          .filter((p) => p && p !== '.')
        if (!parts.length) return
        let current = node
        for (let i = 0; i < parts.length - 1; i += 1) {
          current = ensureDir(current, parts.slice(0, i + 1).join('/'), parts[i], { exists: true })
        }
        const leaf = parts[parts.length - 1]
        const rel = parts.join('/')
        if (entry.dir) {
          ensureDir(current, rel, leaf, { exists: entry.exists })
          return
        }
        if (current.children.has(leaf) && current.children.get(leaf).dir) {
          current.children.get(leaf).files.push({ rel, name: leaf, bytes: entry.bytes, exists: entry.exists })
          return
        }
        current.children.set(leaf, { rel, name: leaf, dir: false, bytes: entry.bytes, exists: entry.exists !== false, virtual: entry.virtual })
      }
      for (const entry of entries || []) putFrom(root, entry)
      return root
    }

    function flattenTree(root) {
      const rows = []
      const walk = (node, depth) => {
        const children = Array.from(node.children ? node.children.values() : [])
        children.sort((a, b) => (b.dir === true) - (a.dir === true) || String(a.name).localeCompare(String(b.name)))
        for (const child of children) {
          rows.push({ node: child, depth })
          if (child.dir) {
            for (const file of child.files || []) rows.push({ node: { ...file, dir: false }, depth: depth + 1 })
            if (child.children && child.children.size) walk(child, depth + 1)
          }
        }
      }
      walk(root, 0)
      return rows
    }

    /* --------------------------- stylesheet --------------------------- */

    const STYLE = `
.msh-root { color: var(--dsw-alias-label-primary); font-size: 13px; line-height: 1.55; display: flex; flex-direction: column; gap: 14px; }
.msh-head { display: flex; flex-wrap: wrap; gap: 12px 16px; align-items: flex-start; justify-content: space-between; }
.msh-title { font-size: 15px; font-weight: 600; letter-spacing: .01em; }
.msh-intro { color: var(--dsw-alias-label-secondary); max-width: 84ch; margin-top: 3px; }
.msh-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
/* 按钮一律无填充：透明底 + 边框，primary 只用边框/文字加强区分，danger 保持红字，
   悬停用 bg-layer-2 做轻反馈（非覆盖色）。界面基线，不引入实心色块。 */
.msh-btn { font: inherit; height: 28px; display: inline-flex; align-items: center; gap: 5px; color: var(--dsw-alias-label-primary); background: transparent; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 0 11px; cursor: pointer; transition: background .12s ease, border-color .12s ease, transform .06s ease; }
.msh-btn:hover { background: var(--dsw-alias-bg-layer-2); }
.msh-btn:active { transform: translateY(1px); }
.msh-btn:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }
.msh-btn-primary { border-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-brand-primary); font-weight: 600; }
.msh-btn-danger { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.msh-btn-ghost { border-color: var(--dsw-alias-border-l1); }
.msh-btn[disabled] { opacity: .45; cursor: default; transform: none; }
.msh-stats { display: flex; flex-wrap: wrap; gap: 6px; }
.msh-chip { border: 1px solid var(--dsw-alias-border-l1); border-radius: 999px; padding: 2px 9px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); font-size: 12px; }
.msh-chip b { color: var(--dsw-alias-label-primary); font-weight: 600; }
.msh-bar { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
.msh-input, .msh-select, .msh-textarea { font: inherit; box-sizing: border-box; min-width: 0; width: 100%; border-radius: 8px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); padding: 5px 9px; }
.msh-input, .msh-select { height: 30px; }
.msh-bar > .msh-input { flex: 1 1 240px; width: auto; }
.msh-bar > .msh-select, .msh-bar > .msh-tab { flex: 0 0 auto; width: auto; }
.msh-textarea { min-height: 88px; max-height: 300px; resize: vertical; font-family: ui-monospace, Consolas, monospace; white-space: pre; line-height: 1.55; }
/* 焦点态：边框必须始终存在。之前把 border-color 置 transparent、只留 outline，
   结果选中后（select 仍带焦点）控件外框消失，浅色主题下 outline 又几乎看不出。
   现在边框自己变品牌色作为焦点指示，outline 只是外圈，两者都不吃掉边框。 */
.msh-input:focus, .msh-select:focus, .msh-textarea:focus { border-color: var(--dsw-alias-brand-primary); outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 1px; }

/* 来源分组卡片 */
.msh-sources { display: grid; grid-template-columns: repeat(auto-fill, minmax(258px, 1fr)); gap: 12px; }
.msh-src { display: flex; align-items: flex-start; gap: 12px; text-align: left; font: inherit; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; padding: 14px 15px; background: var(--dsw-alias-bg-layer-1); transition: border-color .12s ease, background .12s ease, transform .08s ease; }
.msh-src:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.msh-src:active { transform: translateY(1px); }
.msh-src:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.msh-src-on { border-color: var(--dsw-alias-brand-primary); background: var(--dsw-alias-bg-layer-2); }
.msh-avatar { flex: 0 0 auto; width: 40px; height: 40px; border-radius: 11px; border: 1px solid var(--dsw-alias-border-l1); display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-primary, #fff); font-size: 17px; font-weight: 650; letter-spacing: .02em; }
.msh-src-main { min-width: 0; display: flex; flex-direction: column; gap: 4px; flex: 1 1 auto; }
.msh-src-head { display: flex; align-items: center; gap: 7px; min-width: 0; }
.msh-src-name { font-weight: 600; font-size: 13.5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-src-count { font-size: 15px; font-weight: 600; }
.msh-src-count span { font-size: 12px; font-weight: 400; color: var(--dsw-alias-label-secondary); margin-left: 4px; }
.msh-src-path { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

/* 分组内的面包屑 */
.msh-crumb { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.msh-crumb-btn { font: inherit; height: 26px; display: inline-flex; align-items: center; gap: 5px; background: transparent; border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; color: var(--dsw-alias-label-secondary); padding: 0 9px; cursor: pointer; }
.msh-crumb-btn:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.msh-crumb-sep { color: var(--dsw-alias-state-idle-primary); }
.msh-crumb-cur { font-weight: 600; }

.msh-list { display: flex; flex-direction: column; gap: 8px; }
.msh-group { display: flex; flex-direction: column; gap: 6px; }
.msh-group-head { display: flex; gap: 8px; align-items: baseline; flex-wrap: wrap; padding: 2px 0 4px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.msh-group-title { font-weight: 600; }
.msh-group-path { color: var(--dsw-alias-label-secondary); font-family: ui-monospace, Consolas, monospace; font-size: 11px; }
.msh-row { display: grid; grid-template-columns: 56px minmax(150px, 1fr) minmax(160px, 1.5fr) auto; gap: 10px; align-items: center; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 8px 11px; background: var(--dsw-alias-bg-layer-1); }
.msh-row:hover { background: var(--dsw-alias-bg-layer-2); }
.msh-badge { justify-self: start; font-size: 10.5px; font-weight: 600; letter-spacing: .04em; border-radius: 6px; padding: 2px 7px; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.msh-badge-skill { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.msh-name { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; min-width: 0; }
.msh-name-main { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-sub { min-width: 0; overflow: hidden; }
.msh-sub-line { color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-mono { font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-tag { font-size: 11px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; padding: 0 6px; }
.msh-tag-on { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.msh-tag-warn { color: var(--dsw-alias-state-error-primary); border-color: var(--dsw-alias-state-error-primary); }
.msh-tag-dsh { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.msh-row-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
/* Scan-path cards: the path is the headline, the controls are real buttons. */
.msh-srccard { display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; padding: 12px 13px; background: var(--dsw-alias-bg-layer-1); transition: border-color .12s ease, background .12s ease; }
.msh-srccard:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.msh-srccard-top { display: flex; align-items: flex-start; gap: 10px; min-width: 0; }
.msh-srccard-top .msh-avatar { flex: 0 0 auto; width: 30px; height: 30px; border-radius: 9px; font-size: 13px; }
.msh-srccard-body { min-width: 0; flex: 1 1 auto; display: flex; flex-direction: column; gap: 6px; }
.msh-srccard-head { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; min-width: 0; }
.msh-srccard-path { display: flex; align-items: baseline; gap: 7px; min-width: 0; }
.msh-srccard-key { flex: 0 0 auto; font-size: 11px; color: var(--dsw-alias-label-secondary); }
.msh-srccard-path .msh-mono { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-srccard-facts { display: flex; align-items: center; gap: 7px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary); }
.msh-dotsep { color: var(--dsw-alias-label-secondary); }
.msh-flag-warn { color: var(--dsw-alias-state-warn-primary); }
.msh-srccard-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-start; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 8px; margin-top: auto; }
.msh-srccard-actions > .msh-btn { flex: 0 0 auto; white-space: nowrap; writing-mode: horizontal-tb; }
/* 默认约定来源复用普通卡片：恢复操作留在卡片内，不能独立挤在右侧。 */
.msh-src-off, .msh-row-off { opacity: .62; }
.msh-scanrow { align-items: center; }
.msh-scanrow .msh-name .msh-mono { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-row-actions { display: flex; gap: 6px; flex-wrap: wrap; justify-content: flex-end; }
/* 操作按钮永久显示：不做 hover 显隐，列表直接可点。 */
.msh-note { border: 1px solid var(--dsw-alias-border-l1); border-left: 3px solid var(--dsw-alias-state-error-primary); border-radius: 8px; padding: 8px 10px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.msh-banner { border: 1px solid var(--dsw-alias-border-l2); border-left: 3px solid var(--dsw-alias-brand-primary); border-radius: 8px; padding: 9px 11px; background: var(--dsw-alias-bg-layer-1); }
.msh-banner-error { border-left-color: var(--dsw-alias-state-error-primary); }
.msh-pre { margin: 0; padding: 10px 12px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 44vh; overflow: auto; }
.msh-overlay { position: fixed; inset: 0; background: rgba(0,0,0,.45); display: flex; align-items: center; justify-content: center; padding: 20px; z-index: 60; }
/* panel 弹层不用全屏压暗遮罩：它定界在设置区块内部，遮罩会让下层内容透出来。 */
.msh-overlay-clear { background: transparent; pointer-events: none; }
.msh-overlay-clear > .msh-modal { pointer-events: auto; }
.msh-modal { width: min(760px, 100%); max-height: 90vh; overflow: auto; background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; padding: 15px 17px; display: flex; flex-direction: column; gap: 11px; box-shadow: 0 18px 48px rgba(0,0,0,.35); }
.msh-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.msh-modal-title { font-size: 14px; font-weight: 600; display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.msh-form { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px 14px; align-items: start; }
.msh-form > .msh-field-wide { grid-column: 1 / -1; }
@media (max-width: 720px) { .msh-form { grid-template-columns: minmax(0, 1fr); } }
.msh-field { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
.msh-field-wide { grid-column: 1 / -1; }
.msh-label { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.msh-hint { color: var(--dsw-alias-label-secondary); font-size: 11.5px; }
.msh-install-src { display: flex; flex-direction: column; gap: 4px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; padding: 9px 11px; background: var(--dsw-alias-bg-layer-2); }
.msh-install-src-label { font-size: 11px; color: var(--dsw-alias-label-secondary); }
/* ---- 安装视图（面板内嵌页，替代弹框）：渐变横幅卡 + 表单，与列表零重叠 ---- */
.msh-installpage { display: flex; flex-direction: column; gap: 14px; }
.msh-install-banner { display: flex; flex-direction: column; gap: 8px; border-radius: 14px; padding: 16px 18px; background: linear-gradient(135deg, var(--dsw-alias-bg-layer-2), var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l1); }
.msh-install-banner-head { display: flex; gap: 12px; align-items: center; min-width: 0; }
.msh-install-banner-main { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.msh-install-banner-foot { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.msh-install-banner-desc { font-size: 11.5px; line-height: 1.55; color: var(--dsw-alias-label-secondary); white-space: pre-wrap; word-break: break-word; border-top: 1px dashed var(--dsw-alias-border-l1); padding-top: 8px; }
.msh-install-desc-toggle { border: 0; background: transparent; font: inherit; font-size: 11.5px; color: var(--dsw-alias-brand-primary); cursor: pointer; padding: 0; flex: 0 0 auto; }
.msh-install-desc-toggle:hover { text-decoration: underline; }
.msh-install-avatar { width: 46px; height: 46px; border-radius: 12px; display: inline-flex; align-items: center; justify-content: center; font-size: 19px; font-weight: 650; background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1)); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l1); flex: 0 0 auto; }
.msh-install-card-name { font-size: 15px; font-weight: 650; color: var(--dsw-alias-label-primary); word-break: break-all; line-height: 1.35; }
.msh-install-tags { display: flex; gap: 5px; flex-wrap: wrap; }
.msh-install-tag { font-size: 10.5px; color: var(--dsw-alias-label-secondary); border: 1px solid var(--dsw-alias-border-l1); border-radius: 5px; padding: 1px 6px; background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1)); }
.msh-install-body { display: flex; flex-direction: column; gap: 13px; min-width: 0; }
.msh-install-overwrite { margin-top: 2px; }
.msh-install-path-row { display: flex; gap: 6px; align-items: center; }
.msh-install-path-input { flex: 1 1 auto; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-style: dashed; cursor: default; }
.msh-openfolder-wrap { display: inline-flex; align-items: center; gap: 6px; flex: 0 0 auto; }
.msh-openfolder { display: inline-flex; align-items: center; justify-content: center; width: 30px; height: 30px; border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; transition: background .12s ease, color .12s ease, border-color .12s ease; }
.msh-openfolder:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }
.msh-openfolder[disabled] { opacity: .45; cursor: default; }
.msh-openfolder-err { max-width: 220px; white-space: normal; }
.msh-foot-bar { border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 10px; }
/* ---- 扫描路径管理面板（图 2 排版）：两块独立卡片 + 底部说明 ---- */
.msh-scanpanel-card { display: flex; flex-direction: column; gap: 10px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 14px; padding: 16px 18px; background: var(--dsw-alias-bg-layer-1); }
.msh-scanpanel-head { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.msh-scanpanel-head-right { margin-left: auto; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.msh-scanpanel-form { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px 12px; align-items: end; }
.msh-scanpanel-form .msh-field-wide { grid-column: 1 / -1; }
.msh-scanpanel-form > .msh-field:first-child { grid-column: 1 / 2; }
.msh-scanpanel-form > .msh-scanpanel-actions { grid-column: 2 / 3; grid-row: 2; display: flex; gap: 8px; align-items: center; padding-bottom: 2px; }
.msh-scanpanel-form > .msh-field:nth-child(2) { grid-column: 1 / 2; }
.msh-scanpanel-actions { display: flex; gap: 8px; align-items: center; }
/* 本机路径 + 选择文件夹：输入框自适应，按钮固定在右侧同一行。 */
.msh-path-row { display: flex; gap: 8px; align-items: center; min-width: 0; }
.msh-path-row > .msh-input { flex: 1 1 auto; min-width: 0; width: auto; }
.msh-path-row > .msh-openfolder-wrap { flex: 0 0 auto; }
.msh-scanpanel-empty-hint { text-align: center; color: var(--dsw-alias-label-secondary); font-size: 11.5px; padding: 4px 0 2px; }
/* ---- 自定义目标下拉（TargetDropdown）：弹层跟随主题令牌 ---- */
.msh-dd { position: relative; min-width: 0; }
.msh-dd-toggle { display: flex; align-items: center; gap: 8px; width: 100%; height: 30px; font: inherit; text-align: left; background: var(--dsw-alias-bg-layer-1); color: var(--dsw-alias-label-primary); border: 1px solid var(--dsw-alias-border-l2); border-radius: 8px; padding: 0 9px; cursor: pointer; }
.msh-dd-toggle:hover { border-color: var(--dsw-alias-brand-primary); }
.msh-dd-toggle.msh-dd-open { border-color: var(--dsw-alias-brand-primary); }
.msh-dd-value { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-dd-placeholder { color: var(--dsw-alias-label-secondary); }
.msh-dd-caret { flex: 0 0 auto; font-size: 10px; color: var(--dsw-alias-label-secondary); }
.msh-dd-panel { position: absolute; top: calc(100% + 4px); left: 0; right: 0; z-index: 30; max-height: 300px; overflow: auto; display: flex; flex-direction: column; gap: 4px; background: var(--dsw-alias-bg-overlay, var(--dsw-alias-bg-layer-1)); border: 1px solid var(--dsw-alias-border-l2); border-radius: 10px; padding: 6px; box-shadow: 0 12px 32px rgba(0,0,0,.28); }
.msh-dd-search { height: 28px; flex: 0 0 auto; }
.msh-dd-group { display: flex; flex-direction: column; gap: 2px; }
.msh-dd-group-label { font-size: 10.5px; font-weight: 600; letter-spacing: .03em; color: var(--dsw-alias-label-secondary); padding: 5px 7px 2px; }
.msh-dd-item { display: flex; flex-direction: column; gap: 1px; width: 100%; text-align: left; font: inherit; background: transparent; border: 0; border-radius: 7px; padding: 6px 8px; cursor: pointer; color: var(--dsw-alias-label-primary); }
.msh-dd-item:hover { background: var(--dsw-alias-bg-layer-2); }
.msh-dd-item-on { background: var(--dsw-alias-bg-layer-2); }
.msh-dd-item-on .msh-dd-item-name { color: var(--dsw-alias-brand-primary); font-weight: 600; }
.msh-dd-item-name { font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-dd-item-path { font-family: ui-monospace, Consolas, monospace; font-size: 10.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-dd-empty { font-size: 11.5px; color: var(--dsw-alias-label-secondary); padding: 10px; text-align: center; }
.msh-foot-bar .msh-check { margin-right: auto; }
.msh-foot { display: flex; justify-content: flex-end; gap: 8px; align-items: center; flex-wrap: wrap; }
.msh-check { display: flex; gap: 6px; align-items: center; color: var(--dsw-alias-label-secondary); }
.msh-section { font-weight: 600; }
.msh-tabs { display: flex; gap: 6px; flex-wrap: wrap; }
.msh-tab { border: 1px solid var(--dsw-alias-border-l2); background: transparent; border-radius: 7px; height: 26px; padding: 0 10px; font: inherit; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.msh-tab:hover { background: var(--dsw-alias-bg-layer-2); }
.msh-tab-on { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-brand-primary); }
.msh-small { font-size: 11.5px; color: var(--dsw-alias-label-secondary); }
.msh-list-flat { display: flex; flex-direction: column; gap: 6px; }

/* 卡片（条目 / 市场） */
.msh-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(296px, 1fr)); gap: 12px; }
.msh-card { display: flex; flex-direction: column; gap: 9px; text-align: left; font: inherit; cursor: pointer; border: 1px solid var(--dsw-alias-border-l1); border-radius: 13px; padding: 13px 14px; background: var(--dsw-alias-bg-layer-1); transition: border-color .12s ease, background .12s ease, transform .08s ease; }
.msh-card:hover { border-color: var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); }
.msh-card:active { transform: translateY(1px); }
.msh-card:focus-visible { outline: 2px solid var(--dsw-alias-brand-primary); outline-offset: 2px; }
.msh-card-head { display: flex; align-items: center; gap: 9px; min-width: 0; }
.msh-card-title { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; }
.msh-card-body { color: var(--dsw-alias-label-secondary); font-size: 12px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; min-height: 3.6em; }
.msh-card-meta { display: flex; flex-wrap: wrap; gap: 5px; }
.msh-card-foot { display: flex; justify-content: space-between; align-items: center; gap: 8px; border-top: 1px solid var(--dsw-alias-border-l1); padding-top: 9px; flex-wrap: wrap; }


/* 详情：左侧文件树 + 右侧内容 */
/* 详情分栏：左树只放目录名与文件大小，208px 足够；把宽度让给正文，
   中文长段落才不会被迫频繁折行（详情弹框整体才 640px 左右）。 */
.msh-split { display: grid; grid-template-columns: minmax(176px, 208px) minmax(0, 1fr); gap: 10px; align-items: stretch; }
.msh-pane { display: flex; flex-direction: column; min-width: 0; border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1); overflow: hidden; }
.msh-pane-head { display: flex; justify-content: space-between; align-items: center; gap: 8px; height: 34px; flex: 0 0 34px; padding: 0 11px; font-weight: 600; font-size: 12px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border-bottom: 1px solid var(--dsw-alias-border-l1); }
.msh-pane-head .msh-small { font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.msh-tree { flex: 1 1 auto; max-height: 60vh; overflow: auto; padding: 6px 6px 10px; }
.msh-node { display: flex; align-items: center; gap: 6px; width: 100%; height: 26px; text-align: left; background: transparent; border: 0; border-left: 2px solid transparent; font: inherit; color: var(--dsw-alias-label-primary); padding: 0 8px; border-radius: 0 7px 7px 0; cursor: pointer; }
.msh-node:hover { background: var(--dsw-alias-bg-layer-2); }
.msh-node-on { background: var(--dsw-alias-bg-layer-2); border-left-color: var(--dsw-alias-brand-primary); color: var(--dsw-alias-label-primary); font-weight: 600; }
.msh-node-missing { color: var(--dsw-alias-state-idle-primary); font-style: italic; }
.msh-node-ico { flex: 0 0 12px; width: 12px; height: 12px; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-label-secondary); }
.msh-node-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 auto; }
.msh-node-size { flex: 0 0 auto; font-size: 10.5px; font-family: ui-monospace, Consolas, monospace; color: var(--dsw-alias-state-idle-primary); }
.msh-content { flex: 1 1 auto; max-height: 60vh; overflow: auto; padding: 12px 14px; }
.msh-doc-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding-bottom: 10px; margin-bottom: 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.msh-doc-path { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; color: var(--dsw-alias-label-secondary); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; flex: 1 1 240px; }
.msh-md { line-height: 1.68; max-width: 84ch; }
.msh-md h1, .msh-md h2, .msh-md h3, .msh-md h4 { font-weight: 600; margin: 16px 0 8px; line-height: 1.32; }
.msh-md > :first-child { margin-top: 0; }
.msh-md h1 { font-size: 17px; } .msh-md h2 { font-size: 15.5px; } .msh-md h3 { font-size: 14px; } .msh-md h4 { font-size: 13px; }
.msh-md p { margin: 8px 0; }
.msh-md ul, .msh-md ol { margin: 8px 0 8px 22px; padding: 0; }
.msh-md li { margin: 3px 0; }
.msh-md code { font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); border-radius: 4px; padding: 0 4px; }
.msh-md pre { background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; padding: 10px 12px; overflow: auto; font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; line-height: 1.6; white-space: pre; }
.msh-md blockquote { margin: 8px 0; padding: 3px 12px; border-left: 3px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-secondary); }
.msh-md hr { border: 0; border-top: 1px solid var(--dsw-alias-border-l1); margin: 14px 0; }
.msh-md a { color: var(--dsw-alias-brand-primary); }
.msh-jk { color: var(--dsw-alias-brand-primary); }
.msh-js { color: var(--dsw-alias-state-success-primary); }
.msh-jn { color: var(--dsw-alias-brand-primary); }
.msh-jb { color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-label-primary)); }
.msh-jp { color: var(--dsw-alias-label-secondary); }
.msh-modal-sm { width: min(460px, 100%); padding: 14px 16px; gap: 10px; }
.msh-modal-md { width: min(760px, 100%); }
/* 扫描路径配置面板：panel 弹层挂在外层「设置」弹框上，而不是右侧内容列。
   四周各 10% 相对设置弹框计算，左侧导航也包含在定位范围内。
   找不到设置弹框时退化为 position:fixed 的视口 10% 兜底。
   弹窗整体自身滚动，来源列表单列排布，窄宽度下也不溢出。 */
/* 遮罩压暗设置弹框区域（不含窗口其它部分），弹框因此有层次；遮罩本身
   接收点击，点外围即关闭本弹框，不会连带关掉设置。 */
.msh-overlay-anchor { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,.45); z-index: 60; pointer-events: auto; }
/* 两种 panel 档共用的表面样式：内容弹框铺到四周各 10%，确认框保持紧凑居中。 */
.msh-overlay-anchor > .msh-modal-panel, .msh-overlay-anchor > .msh-modal-panel-sm { pointer-events: auto; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; box-shadow: 0 18px 48px rgba(0,0,0,.35); /* Portal 把弹框移进设置面板，插件在 .msh-root 上声明的排版基准不再被继承；不补回来，宿主字号会接管并把控件撑大到互相遮挡。 */ font-size: 13px; line-height: 1.55; color: var(--dsw-alias-label-primary); }
.msh-overlay-anchor > .msh-modal-panel { position: absolute; top: 10%; bottom: 10%; left: 10%; right: 10%; width: auto; height: auto; }
.msh-overlay-anchor > .msh-modal-panel-sm { position: relative; width: min(460px, 80%); max-height: 80%; }
/* panel 内的来源列表强制单列：窄弹窗下双列网格会把卡片挤碎、按钮溢出。 */
.msh-overlay-anchor > .msh-modal-panel .msh-sources { grid-template-columns: minmax(0, 1fr); }
/* 详情分栏：60vh 是相对视口的，而 panel 弹框只有设置弹框的八成高，
   两者叠加会让弹框和分栏各出一根滚动条。收进弹框自身高度，只留一处滚动。 */
.msh-modal-panel .msh-tree, .msh-modal-panel .msh-content { max-height: min(42vh, 420px); }
/* 窄弹框中的来源列表用两列，信息区自适应；操作按钮整行右对齐，保持横排。 */
.msh-modal-panel .msh-scanrow { grid-template-columns: 56px minmax(0, 1fr); align-items: start; }
.msh-modal-panel .msh-scanrow > .msh-sub { grid-column: 2; min-width: 0; }
.msh-modal-panel .msh-scanrow > .msh-row-actions { grid-column: 1 / -1; flex-direction: row; flex-wrap: wrap; justify-content: flex-end; width: 100%; }
.msh-modal-panel .msh-scanrow > .msh-row-actions > .msh-btn { flex: 0 0 auto; white-space: nowrap; writing-mode: horizontal-tb; }
.msh-modal-panel.msh-modal-panel-fallback { position: fixed; top: 10vh; left: 10vw; width: 80vw; height: 80vh; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; box-shadow: none; }
.msh-modal-panel-sm.msh-modal-panel-fallback { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); width: min(460px, 80vw); max-height: 80vh; overflow-y: auto; overflow-x: hidden; background: var(--dsw-alias-bg-layer-1); border: 1px solid var(--dsw-alias-border-l2); border-radius: 14px; box-shadow: none; }
.msh-modal-panel.msh-modal-panel-fallback .msh-sources { grid-template-columns: minmax(0, 1fr); }
.msh-modal-lg { width: min(1240px, 100%); }
.msh-modal-head .msh-btn-ghost { width: 26px; min-width: 26px; padding: 0; justify-content: center; font-size: 15px; line-height: 1; border-color: var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); }
.msh-modal-head .msh-btn-ghost:hover { color: var(--dsw-alias-label-primary); border-color: var(--dsw-alias-border-l2); }

/* 移除确认：小而清楚 */
.msh-confirm { display: flex; gap: 12px; align-items: flex-start; }
.msh-confirm-icon { flex: 0 0 auto; width: 32px; height: 32px; border-radius: 9px; display: flex; align-items: center; justify-content: center; color: var(--dsw-alias-state-error-primary); border: 1px solid var(--dsw-alias-state-error-primary); font-size: 16px; line-height: 1; }
.msh-confirm-icon-info { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-brand-primary); }
.msh-confirm-body { min-width: 0; display: flex; flex-direction: column; gap: 7px; flex: 1 1 auto; }
.msh-confirm-title { font-weight: 600; font-size: 13.5px; }
.msh-confirm-text { color: var(--dsw-alias-label-secondary); font-size: 12px; }
.msh-confirm-path { font-family: ui-monospace, Consolas, monospace; font-size: 11px; color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l1); border-radius: 7px; padding: 6px 9px; max-height: 76px; overflow: auto; white-space: pre-wrap; word-break: break-all; }

/* 状态点 */
.msh-status { display: inline-flex; align-items: center; gap: 5px; font-size: 11px; border-radius: 999px; padding: 1px 9px 1px 7px; border: 1px solid var(--dsw-alias-border-l1); color: var(--dsw-alias-label-secondary); background: var(--dsw-alias-bg-layer-1); }
.msh-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; flex: 0 0 auto; }
.msh-status-ok { color: var(--dsw-alias-state-success-primary); border-color: var(--dsw-alias-state-success-primary); }
.msh-status-warn { color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-state-error-primary)); border-color: var(--dsw-alias-state-warn-primary, var(--dsw-alias-state-error-primary)); }
.msh-status-off { color: var(--dsw-alias-state-idle-primary); }
.msh-status-ext { color: var(--dsw-alias-brand-primary); border-color: var(--dsw-alias-border-l2); }

/* 表单分段控件与校验 */
.msh-seg { display: inline-flex; border: 1px solid var(--dsw-alias-border-l2); border-radius: 9px; overflow: hidden; background: var(--dsw-alias-bg-layer-1); }
.msh-seg > button { border: 0; border-radius: 0; height: 28px; padding: 0 14px; font: inherit; background: transparent; color: var(--dsw-alias-label-secondary); cursor: pointer; }
.msh-seg > button:hover { background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.msh-seg-on { background: var(--dsw-alias-bg-layer-2) !important; color: var(--dsw-alias-label-primary) !important; font-weight: 600; }
.msh-err { color: var(--dsw-alias-state-error-primary); font-size: 11.5px; }
.msh-ok-note { color: var(--dsw-alias-state-success-primary); font-size: 11.5px; }
.msh-preview { margin: 0; padding: 9px 11px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 9px; background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); font-family: ui-monospace, Consolas, monospace; font-size: 11.5px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 190px; overflow: auto; }
.msh-tpl { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
.msh-block { display: flex; flex-direction: column; gap: 7px; border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; padding: 10px 12px; background: var(--dsw-alias-bg-layer-1); }
.msh-block-title { font-size: 12px; font-weight: 600; color: var(--dsw-alias-label-secondary); }
.msh-mcp-card { border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; padding: 12px 14px; background: var(--dsw-alias-bg-layer-1); display: flex; flex-direction: column; gap: 6px; }
.msh-mcp-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.msh-mcp-status { font-size: 11.5px; color: var(--dsw-alias-label-secondary); flex: 1 1 auto; }
.msh-mcp-dot { width: 9px; height: 9px; border-radius: 50%; flex: 0 0 auto; background: var(--dsw-alias-state-idle-primary); }
.msh-mcp-dot-ok { background: var(--dsw-alias-state-success-primary); }
.msh-mcp-dot-bad { background: var(--dsw-alias-state-error-primary); }
.msh-mcp-dot-warn { background: var(--dsw-alias-state-warn-primary); }
.msh-mcp-dot-off { background: var(--dsw-alias-label-secondary); opacity: 0.55; }
.msh-mcp-name { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.msh-mcp-meta { font-size: 11.5px; color: var(--dsw-alias-label-secondary); word-break: break-all; }
.msh-mcp-tools-toggle { border: 0; background: transparent; font: inherit; font-size: 11.5px; color: var(--dsw-alias-label-secondary); cursor: pointer; padding: 0; text-align: left; }
.msh-mcp-tools-toggle:hover { color: var(--dsw-alias-label-primary); }
.msh-mcp-tool { display: flex; flex-direction: column; gap: 2px; border-top: 1px solid var(--dsw-alias-border-l1); padding: 5px 0; }
.msh-mcp-tool:first-child { border-top: 0; }
@media (max-width: 900px) { .msh-split { grid-template-columns: 1fr; } .msh-tree, .msh-content { max-height: 38vh; } .msh-row { grid-template-columns: 52px 1fr; } .msh-row-actions { grid-column: 1 / -1; } }
`

    /* --------------------------- primitives --------------------------- */

    function Btn(props) {
      const extra = props.kind === 'primary' ? ' msh-btn-primary' : props.kind === 'danger' ? ' msh-btn-danger' : props.kind === 'ghost' ? ' msh-btn-ghost' : ''
      return h(
        'button',
        {
          type: 'button',
          className: 'msh-btn' + extra,
          disabled: props.disabled,
          onClick: props.onClick,
          title: props.title,
          'aria-label': props['aria-label'],
        },
        props.children,
      )
    }

    function Field(props) {
      return h(
        'label',
        { className: 'msh-field' + (props.wide ? ' msh-field-wide' : '') },
        h('span', { className: 'msh-label' }, props.label),
        props.children,
        props.hint ? h('span', { className: 'msh-hint' }, props.hint) : null,
      )
    }

    function Tag(props) {
      const extra = props.on ? ' msh-tag-on' : props.warn ? ' msh-tag-warn' : ''
      return h('span', { className: 'msh-tag' + extra }, props.children)
    }

    /** Only the outer Settings dialog bounds this panel; its scrolling options column does not. */
    function settingsDialogFor(backdropEl) {
      const root = backdropEl && backdropEl.parentElement && backdropEl.parentElement.closest('.msh-root')
      return root && root.closest('[data-shortcut-modal="settings"][role="dialog"]')
    }

    function Modal(props) {
      const mountPoint = useRef(null)
      const [panelPlacement, setPanelPlacement] = useState(null)
      useEffect(() => {
        const onKey = (event) => {
          if (event.key !== 'Escape') return
          // 内层弹框先消费 Esc，避免宿主设置弹框在同一按键中一起关闭。
          event.preventDefault()
          event.stopImmediatePropagation()
          props.onClose()
        }
        document.addEventListener('keydown', onKey)
        return () => document.removeEventListener('keydown', onKey)
      }, [props.onClose])
      const size = props.size === 'sm' ? 'msh-modal-sm' : props.size === 'md' ? 'msh-modal-md' : props.size === 'panel' ? 'msh-modal-panel' : props.size === 'panel-sm' ? 'msh-modal-panel-sm' : 'msh-modal-lg'
      const skin = props.dark ? ' msh-modal-dark' : ''
      // panel / panel-sm 都通过 React Portal 挂到外层「设置」dialog：React 始终
      // 拥有弹框 DOM 的创建与卸载，不再手动搬移或删除它。绘制前确定 portal 容器，
      // 首帧直接以最终位置显示，不经过 fixed 备用样式。没有宿主时走视口兜底。
      // 外围压暗遮罩覆盖整个设置弹框，点遮罩关闭由 overlay 自身的 mousedown 处理。
      const anchored = props.size === 'panel' || props.size === 'panel-sm'
      useLayoutEffect(() => {
        if (props.size !== 'panel' && props.size !== 'panel-sm') return undefined
        const root = mountPoint.current && mountPoint.current.closest('.msh-root')
        const host = root && root.closest('[data-shortcut-modal="settings"][role="dialog"]')
        const originalPosition = host && host.style.position
        if (host && window.getComputedStyle(host).position === 'static') host.style.position = 'relative'
        setPanelPlacement({ host: host || null, fallback: !host })
        return () => {
          if (host) host.style.position = originalPosition
        }
      }, [props.size])
      const panelFallback = anchored && (!panelPlacement || panelPlacement.fallback)
      const overlay = h(
        'div',
        {
          className:
            'msh-overlay' +
            (anchored ? (panelFallback ? ' msh-overlay-clear' : ' msh-overlay-anchor') : ''),
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) props.onClose()
          },
        },
        h(
          'div',
          {
            className: 'msh-modal ' + size + skin + (panelFallback ? ' msh-modal-panel-fallback' : ''),
            role: 'dialog',
            'aria-modal': 'true',
            // ariaLabel 是调用方特意给的更完整名称（动作 + 对象）；之前 title 为
            // 字符串时它被整个忽略，确认框的可访问名只剩「停用」这种动词。
            'aria-label': props.ariaLabel || (typeof props.title === 'string' ? props.title : ''),
          },
          h(
            'div',
            { className: 'msh-modal-head' },
            h('div', { className: 'msh-modal-title' }, props.title),
            h(Btn, { kind: 'ghost', onClick: props.onClose, 'aria-label': props.closeLabel }, '×'),
          ),
          props.children,
        ),
      )
      if (!anchored) return overlay
      const panel = panelPlacement && panelPlacement.host ? createPortal(overlay, panelPlacement.host) : overlay
      // 仅保留一个无布局、无样式的定位参照；首次提交不绘制任何弹框。
      return h(React.Fragment, null, h('span', { ref: mountPoint, hidden: true, 'aria-hidden': true, style: { display: 'none' } }), panel)
    }

    function Banner(props) {
      if (!props.message) return null
      return h(
        'div',
        { className: 'msh-banner' + (props.error ? ' msh-banner-error' : '') },
        h('div', { className: 'msh-section' }, props.title),
        h('div', { className: 'msh-mono', style: { whiteSpace: 'pre-wrap', wordBreak: 'break-word', overflow: 'visible' } }, props.message),
      )
    }

    function TargetSelect(props) {
      const groups = useMemo(() => {
        const map = new Map()
        for (const target of props.targets) {
          const bucket = map.get(target.scopeId) || { label: target.scopeLabel, items: [] }
          bucket.items.push(target)
          map.set(target.scopeId, bucket)
        }
        return Array.from(map.values())
      }, [props.targets])
      return h(
        'select',
        { className: 'msh-select', value: props.value || '', onChange: (event) => props.onChange(event.target.value) },
        h('option', { value: '' }, props.placeholder),
        groups.map((group) =>
          h(
            'optgroup',
            { key: group.label, label: group.label },
            group.items.map((target) => h('option', { key: target.id, value: target.id }, target.label + (target.exists ? '' : ' （将创建）') + (target.missingScope ? ' （目录不存在）' : ''))),
          ),
        ),
      )
    }

    /**
     * 自定义目标下拉（安装弹窗用）：替换生硬的原生 select 弹层。
     * 折叠按钮 + 弹出列表：组标题（浅灰小字）+ 选项行（名称/路径两行），
     * 选中行高亮；支持按名称过滤；点击遮罩或再点按钮收起。
     * 弹层自身跟随主题令牌（.msh-dd），暗色皮肤通过 .msh-modal-dark 后代选择器微调。
     */
    function TargetDropdown(props) {
      const groups = useMemo(() => {
        const map = new Map()
        for (const target of props.targets) {
          const bucket = map.get(target.scopeId) || { label: target.scopeLabel, items: [] }
          bucket.items.push(target)
          map.set(target.scopeId, bucket)
        }
        return Array.from(map.values())
      }, [props.targets])
      const [open, setOpen] = useState(false)
      const [query, setQuery] = useState('')
      const wrapRef = useRef(null)
      useEffect(() => {
        if (!open) return undefined
        const onDoc = (event) => {
          if (wrapRef.current && !wrapRef.current.contains(event.target)) setOpen(false)
        }
        const onKey = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        document.addEventListener('mousedown', onDoc)
        document.addEventListener('keydown', onKey)
        return () => {
          document.removeEventListener('mousedown', onDoc)
          document.removeEventListener('keydown', onKey)
        }
      }, [open])
      const chosen = (props.targets || []).find((target) => target.id === props.value)
      const needle = query.trim().toLowerCase()
      const filtered = groups
        .map((group) => ({
          ...group,
          items: group.items.filter((target) => !needle || (target.label + ' ' + target.path + ' ' + target.scopeLabel).toLowerCase().includes(needle)),
        }))
        .filter((group) => group.items.length)
      const toggle = () => {
        setOpen((value) => !value)
        setQuery('')
      }
      return h(
        'div',
        { className: 'msh-dd', ref: wrapRef },
        h(
          'button',
          {
            type: 'button',
            className: 'msh-dd-toggle' + (open ? ' msh-dd-open' : ''),
            onClick: toggle,
            'aria-haspopup': 'listbox',
            'aria-expanded': open ? 'true' : 'false',
          },
          h('span', { className: 'msh-dd-value' + (chosen ? '' : ' msh-dd-placeholder') }, chosen ? chosen.label : props.placeholder || ''),
          h('span', { className: 'msh-dd-caret', 'aria-hidden': true }, open ? '▴' : '▾'),
        ),
        open
          ? h(
              'div',
              { className: 'msh-dd-panel', role: 'listbox' },
              (props.targets || []).length > 8
                ? h('input', {
                    className: 'msh-input msh-dd-search',
                    value: query,
                    placeholder: t0(props.t, 'search'),
                    onChange: (event) => setQuery(event.target.value),
                  })
                : null,
              filtered.length
                ? filtered.map((group) =>
                    h(
                      'div',
                      { key: group.label, className: 'msh-dd-group' },
                      h('div', { className: 'msh-dd-group-label' }, group.label),
                      group.items.map((target) =>
                        h(
                          'button',
                          {
                            key: target.id,
                            type: 'button',
                            role: 'option',
                            'aria-selected': target.id === props.value ? 'true' : 'false',
                            className: 'msh-dd-item' + (target.id === props.value ? ' msh-dd-item-on' : ''),
                            onClick: () => {
                              props.onChange(target.id)
                              setOpen(false)
                            },
                          },
                          h('span', { className: 'msh-dd-item-name' }, target.label + (target.exists ? '' : '（将创建）') + (target.missingScope ? '（目录不存在）' : '')),
                          h('span', { className: 'msh-dd-item-path' }, target.pathDisplay || target.path),
                        ),
                      ),
                    ),
                  )
                : h('div', { className: 'msh-dd-empty' }, t0(props.t, 'empty')),
            )
          : null,
      )
    }

    function SourceCard(props) {
      const { source, t, active } = props
      const avatar = avatarFor(source.short)
      const unit = t('groupSkills')
      const badges = []
      if (source.dsh) badges.push(h(Tag, { key: 'd', on: true }, t('groupDsh')))
      else if (source.custom) badges.push(h(Tag, { key: 'c' }, t('groupCustom')))
      else badges.push(h(Tag, { key: 'b' }, t('groupBuiltin')))
      if (source.readOnly) badges.push(h(Tag, { key: 'ro', warn: true }, t('groupReadOnly')))
      return h(
        'button',
        {
          type: 'button',
          className: 'msh-src' + (active ? ' msh-src-on' : ''),
          onClick: () => props.onOpen(source),
          title: source.label,
          'aria-pressed': active ? 'true' : 'false',
        },
        h('span', { className: 'msh-avatar', style: { background: avatar.background }, 'aria-hidden': true }, avatar.letter),
        h(
          'span',
          { className: 'msh-src-main' },
          h('span', { className: 'msh-src-head' }, h('span', { className: 'msh-src-name' }, source.short), badges),
          h(
            'span',
            { className: 'msh-src-count' },
            String(source.count),
            h(
              'span',
              null,
              ' ' + unit + (source.live ? ' · ' + source.live + ' ' + t('flagLive') : ''),
            ),
          ),
          h('span', { className: 'msh-src-path' }, source.pathDisplay || source.path || source.label),
          source.exists === false ? h('span', { className: 'msh-small' }, t('groupMissing')) : null,
        ),
      )
    }

    function Crumb(props) {
      return h(
        'div',
        { className: 'msh-crumb' },
        h('button', { type: 'button', className: 'msh-crumb-btn', onClick: props.onBack }, '← ' + props.backLabel),
        h('span', { className: 'msh-crumb-sep' }, '/'),
        props.avatar ? h('span', { className: 'msh-avatar', style: { width: 20, height: 20, borderRadius: 6, fontSize: 11, background: props.avatar.background } }, props.avatar.letter) : null,
        h('span', { className: 'msh-crumb-cur' }, props.title),
        h('span', { className: 'msh-small' }, props.meta || ''),
      )
    }

    /** Items of one opened source only — the page never mixes two groups. */
    function groupItemsBySource(items, sourceId) {
      const list = Array.isArray(items) ? items : []
      return sourceId ? list.filter((item) => item && item.sourceId === sourceId) : list.slice()
    }

    /* --------------------------- content viewers --------------------------- */

    function inlineNodes(text, keyBase) {
      const out = []
      const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\[[^\]]+\]\([^)\s]+\))|(\*[^*\s][^*]*\*)|(_[^_\s]+_)/g
      let last = 0
      let match
      let index = 0
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) out.push(text.slice(last, match.index))
        const token = match[0]
        const key = keyBase + '-i' + index
        if (token.startsWith('`')) out.push(h('code', { key }, token.slice(1, -1)))
        else if (token.startsWith('**')) out.push(h('strong', { key }, token.slice(2, -2)))
        else if (token.startsWith('*') || token.startsWith('_')) out.push(h('em', { key }, token.slice(1, -1)))
        else {
          const split = /\[([^\]]*)\]\(([^)\s]+)\)/.exec(token)
          const href = split ? split[2] : ''
          if (/^https?:\/\//i.test(href)) out.push(h('a', { key, href, target: '_blank', rel: 'noreferrer noopener' }, split[1] || href))
          else out.push(token)
        }
        last = match.index + token.length
        index += 1
      }
      if (last < text.length) out.push(text.slice(last))
      return out
    }

    function MarkdownView(props) {
      const blocks = useMemo(() => {
        const lines = String(props.text || '').replace(/\r\n/g, '\n').split('\n')
        const out = []
        let paragraph = []
        let list = null
        let fence = null
        let front = null
        const flushParagraph = () => {
          if (!paragraph.length) return
          out.push({ type: 'p', text: paragraph.join(' ') })
          paragraph = []
        }
        const flushList = () => {
          if (list && list.items.length) out.push(list)
          list = null
        }
        for (let i = 0; i < lines.length; i += 1) {
          const line = lines[i]
          if (i === 0 && line.trim() === '---') {
            let j = i + 1
            const raw = []
            while (j < lines.length && lines[j].trim() !== '---') {
              raw.push(lines[j])
              j += 1
            }
            if (j < lines.length) {
              front = raw
              i = j
              continue
            }
          }
          if (/^```/.test(line.trim())) {
            if (fence) {
              out.push({ type: 'code', text: fence.join('\n'), lang: fence.lang })
              fence = null
            } else {
              flushParagraph()
              flushList()
              fence = []
              fence.lang = line.trim().slice(3).trim()
            }
            continue
          }
          if (fence) {
            fence.push(line)
            continue
          }
          const heading = /^(#{1,6})\s+(.*)$/.exec(line)
          const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
          const number = /^\s*\d+[.)]\s+(.*)$/.exec(line)
          const quote = /^\s*>\s?(.*)$/.exec(line)
          if (heading) {
            flushParagraph()
            flushList()
            out.push({ type: 'h', level: heading[1].length, text: heading[2] })
            continue
          }
          if (quote) {
            flushParagraph()
            flushList()
            out.push({ type: 'quote', text: quote[1] })
            continue
          }
          if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) {
            flushParagraph()
            flushList()
            out.push({ type: 'hr' })
            continue
          }
          if (bullet || number) {
            flushParagraph()
            const wantOrdered = !!number
            const text = (bullet || number)[1]
            if (!list || list.ordered !== wantOrdered) {
              flushList()
              list = { type: 'list', ordered: wantOrdered, items: [] }
            }
            list.items.push(text)
            continue
          }
          if (!line.trim()) {
            flushParagraph()
            flushList()
            continue
          }
          paragraph.push(line.trim())
        }
        flushParagraph()
        flushList()
        if (fence) out.push({ type: 'code', text: fence.join('\n') })
        return { blocks: out, front }
      }, [props.text])

      const children = []
      if (blocks.front && blocks.front.length) {
        children.push(
          h(
            'div',
            { key: 'front', className: 'msh-list-flat', style: { marginBottom: 8 } },
            h('div', { className: 'msh-section' }, 'frontmatter'),
            h('pre', { className: 'msh-pre', style: { maxHeight: '18vh' } }, blocks.front.join('\n')),
          ),
        )
      }
      blocks.blocks.forEach((block, index) => {
        const key = 'b' + index
        if (block.type === 'h') children.push(h('h' + Math.min(4, Math.max(1, block.level)), { key }, inlineNodes(block.text, key)))
        else if (block.type === 'p') children.push(h('p', { key }, inlineNodes(block.text, key)))
        else if (block.type === 'code') children.push(h('pre', { key }, block.text))
        else if (block.type === 'quote') children.push(h('blockquote', { key }, inlineNodes(block.text, key)))
        else if (block.type === 'hr') children.push(h('hr', { key }))
        else if (block.type === 'list')
          children.push(
            h(block.ordered ? 'ol' : 'ul', { key }, block.items.map((item, i) => h('li', { key: key + '-' + i }, inlineNodes(item, key + '-' + i)))),
          )
      })
      if (!children.length) children.push(h('div', { className: 'msh-small', key: 'empty' }, '—'))
      return h('div', { className: 'msh-md' }, children)
    }

    function JsonView(props) {
      const nodes = useMemo(() => {
        const text = String(props.text || '')
        const out = []
        const pattern = /("(?:[^"\\]|\\.)*"\s*:)|("(?:[^"\\]|\\.)*")|(\b(?:true|false|null)\b)|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|([{}[\],:])|([^"{}\[\],:.\-]+)/g
        let match
        let index = 0
        while ((match = pattern.exec(text)) !== null) {
          const token = match[0]
          const cls = match[1] ? 'msh-jk' : match[2] ? 'msh-js' : match[3] ? 'msh-jb' : match[4] ? 'msh-jn' : match[5] ? 'msh-jp' : ''
          if (cls) out.push(h('span', { key: 't' + index, className: cls }, token))
          else out.push(token)
          index += 1
        }
        return out.length ? out : [text]
      }, [props.text])
      return h('pre', { className: 'msh-pre' }, nodes)
    }

    function IconChevron(props) {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: 11, height: 11, 'aria-hidden': true, style: { transform: props.open ? 'rotate(90deg)' : 'none', transition: 'transform .12s ease' } },
        h('path', { d: 'M6 3.5 10.5 8 6 12.5', fill: 'none', stroke: 'currentColor', strokeWidth: 1.7, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function IconFolder(props) {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: 13, height: 13, 'aria-hidden': true },
        h('path', {
          d: 'M1.9 4.1h4.2l1.2 1.4h6.8v7.3H1.9z',
          fill: props.open ? 'currentColor' : 'none',
          fillOpacity: props.open ? 0.16 : 0,
          stroke: 'currentColor',
          strokeWidth: 1.25,
          strokeLinejoin: 'round',
        }),
      )
    }

    function IconFile() {
      return h(
        'svg',
        { viewBox: '0 0 16 16', width: 13, height: 13, 'aria-hidden': true },
        h('path', { d: 'M4.1 1.9h5.1L13 5.7v8.4H4.1z', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
        h('path', { d: 'M9.2 2v3.8H13', fill: 'none', stroke: 'currentColor', strokeWidth: 1.2, strokeLinejoin: 'round' }),
      )
    }

    function FileTree(props) {
      const [open, setOpen] = useState({})
      const entries = props.entries || []
      const tree = useMemo(() => buildTree(entries), [entries])
      const rows = useMemo(() => flattenTree(tree), [tree])
      useEffect(() => {
        setOpen({})
      }, [props.signature])

      const collapsed = (rel) => {
        const parts = String(rel || '').split('/').filter(Boolean)
        parts.pop()
        while (parts.length) {
          const key = parts.join('/')
          // A folder counts as closed until the user opens it, when the caller asks
          // for that; the market list keeps its old expanded-by-default reading.
          const isOpen = open[key] === undefined ? !props.collapsedByDefault : open[key]
          if (!isOpen) return true
          parts.pop()
        }
        return false
      }
      const visible = rows.filter((row) => !collapsed(row.node.rel))

      return h(
        'div',
        { className: 'msh-tree', role: 'tree', 'aria-label': props.label },
        visible.length
          ? visible.map((row) => {
              const node = row.node
              const key = node.rel || node.name
              const isOpen = open[key] === undefined ? !props.collapsedByDefault : open[key]
              const isSelected = props.selected === node.rel
              return h(
                'button',
                {
                  key,
                  type: 'button',
                  className: 'msh-node' + (isSelected ? ' msh-node-on' : '') + (node.exists === false ? ' msh-node-missing' : ''),
                  style: { paddingLeft: 8 + row.depth * 14 },
                  role: 'treeitem',
                  'aria-level': row.depth + 1,
                  'aria-expanded': node.dir ? isOpen : undefined,
                  'aria-selected': isSelected,
                  title: node.rel || node.name,
                  onClick: () => {
                    if (node.dir) {
                      if (props.expandable && !node.children.size && props.onExpand) props.onExpand(node.rel)
                      setOpen((current) => ({ ...current, [key]: !isOpen }))
                      return
                    }
                    props.onSelect(node.rel)
                  },
                },
                h(
                  'span',
                  { className: 'msh-node-ico' },
                  node.dir ? (props.expandable ? h(IconChevron, { open: isOpen }) : null) : h(IconFile, null),
                ),
                node.dir ? h(IconFolder, { open: isOpen }) : null,
                h('span', { className: 'msh-node-name' }, node.name),
                node.bytes !== undefined && !node.dir ? h('span', { className: 'msh-node-size' }, formatBytes(node.bytes)) : null,
              )
            })
          : h('div', { className: 'msh-small', style: { padding: '4px 8px' } }, '—'),
      )
    }

    const KIND_LABEL = { markdown: 'Markdown', json: 'JSON', text: '文本', binary: '二进制', dir: '目录' }

    function FileContent(props) {
      const t = props.t
      const file = props.file
      const [rawMode, setRawMode] = useState(false)
      if (!file || !file.path) return h('div', { className: 'msh-small' }, t('selectFile'))
      const note = file.note || (file.kind === 'dir' ? t('folderNode') : file.kind === 'binary' ? t('binaryNode') : '')
      const showableText = file.text && file.text.length > 0
      return h(
        'div',
        null,
        h(
          'div',
          { className: 'msh-doc-head' },
          h('span', { className: 'msh-tag' }, KIND_LABEL[file.kind] || file.kind || '文件'),
          h('span', { className: 'msh-doc-path', title: file.path }, file.path),
          file.bytes !== undefined ? h('span', { className: 'msh-small' }, formatBytes(file.bytes)) : null,
          file.truncated ? h('Tag', { warn: true }, 'truncated') : null,
          file.kind === 'markdown' || file.kind === 'json'
            ? h('button', { type: 'button', className: 'msh-tab' + (rawMode ? ' msh-tab-on' : ''), onClick: () => setRawMode((value) => !value) }, rawMode ? t('rendered') : t('raw'))
            : null,
        ),
        note ? h('div', { className: 'msh-note', style: { marginBottom: 10 } }, note) : null,
        !showableText ? h('div', { className: 'msh-small' }, t('noContent')) : null,
        showableText && (rawMode || file.kind === 'text') ? h('pre', { className: 'msh-pre' }, file.text) : null,
        showableText && !rawMode && file.kind === 'markdown' ? h(MarkdownView, { text: file.text }) : null,
        showableText && !rawMode && file.kind === 'json' ? h(JsonView, { text: file.text }) : null,
      )
    }

    /* --------------------------- split detail --------------------------- */

    function SplitDetail(props) {
      const t = props.t
      const summary = props.summary || {}
      const signature = props.signature || ''
      const [state, setState] = useState({ tree: props.tree, file: props.file, busy: false, error: '' })
      const lastSignature = useRef(null)
      useEffect(() => {
        if (lastSignature.current === signature) return
        lastSignature.current = signature
        setState({ tree: props.tree, file: props.file, busy: false, error: '' })
      }, [signature, props.tree, props.file])

      const load = async (rel) => {
        setState((current) => ({ ...current, busy: true, error: '' }))
        try {
          const data = await props.onLoadFile(rel)
          setState((current) => ({ ...current, file: data.file || data.content, tree: data.tree || current.tree, busy: false }))
        } catch (caught) {
          setState((current) => ({ ...current, busy: false, error: String((caught && caught.message) || caught) }))
        }
      }

      const expand = async (rel) => {
        if (!props.onExpand) return
        setState((current) => ({ ...current, busy: true }))
        try {
          const data = await props.onExpand(rel)
          const children = (data.nodes || []).map((node) => ({ rel: node.rel, name: node.name, dir: node.dir, bytes: node.bytes, exists: node.exists }))
          setState((current) => {
            const merged = [...(current.tree.nodes || current.tree.files || []), ...children]
            const seen = new Set()
            const unique = merged.filter((node) => {
              const key = node.rel === undefined ? node.path : node.rel
              if (seen.has(key)) return false
              seen.add(key)
              return true
            })
            return { ...current, busy: false, tree: { ...current.tree, nodes: unique, files: unique } }
          })
        } catch (caught) {
          setState((current) => ({ ...current, busy: false, error: String((caught && caught.message) || caught) }))
        }
      }

      const entries = state.tree && (state.tree.nodes || state.tree.files) ? state.tree.nodes || state.tree.files : []
      const selected = state.file && state.file.path ? state.file.path : ''
      const fileCount = entries.filter((entry) => entry.dir !== true).length

      return h(
        'div',
        { className: 'msh-list-flat', style: { gap: 10 } },
        h(
          'div',
          { className: 'msh-stats' },
          summary.project ? h('span', { className: 'msh-chip' }, summary.project) : null,
          summary.formatLabel ? h('span', { className: 'msh-chip' }, summary.formatLabel) : null,
          summary.client ? h('span', { className: 'msh-chip' }, summary.client) : null,
          summary.transport ? h('span', { className: 'msh-chip' }, summary.transport) : null,
          summary.kind === 'skill' ? h('span', { className: 'msh-chip' }, (summary.live ? t('flagLive') : t('flagOffline')) + (summary.approxTokens ? ' · ~' + summary.approxTokens + ' token' : '')) : null,
          summary.inDsh ? h('span', { className: 'msh-chip' }, t('installedDsh')) : null,
          summary.readOnly ? h('span', { className: 'msh-chip' }, t('flagReadOnly')) : null,
          summary.version ? h('span', { className: 'msh-chip' }, 'v' + summary.version) : null,
          summary.bytes !== undefined ? h('span', { className: 'msh-chip' }, formatBytes(summary.bytes)) : null,
        ),
        summary.description || summary.summary ? h('div', { className: 'msh-sub-line', style: { whiteSpace: 'normal' } }, summary.description || summary.summary) : null,
        summary.envKeys && summary.envKeys.length ? h('div', { className: 'msh-small' }, 'env: ' + summary.envKeys.join(', ')) : null,
        summary.headerKeys && summary.headerKeys.length ? h('div', { className: 'msh-small' }, 'headers: ' + summary.headerKeys.join(', ')) : null,
        summary.homepage ? h('a', { className: 'msh-small', href: summary.homepage, target: '_blank', rel: 'noreferrer noopener' }, summary.homepage) : null,
        state.error ? h('div', { className: 'msh-note' }, state.error) : null,
        h(
          'div',
          { className: 'msh-split' },
          h(
            'div',
            { className: 'msh-pane' },
            h(
              'div',
              { className: 'msh-pane-head' },
              h('span', null, t('tree')),
              h('span', { className: 'msh-small', title: (state.tree && state.tree.root) || '' }, ((state.tree && state.tree.rootLabel) || '') + ' · ' + fileCount + ' ' + t('files')),
            ),
            h(FileTree, {
              entries,
              selected,
              label: t('tree'),
              signature: (state.tree && state.tree.root) || '',
              expandable: !!(state.tree && state.tree.expandable),
              collapsedByDefault: props.collapsedByDefault === true,
              onSelect: load,
              onExpand: expand,
            }),
          ),
          h(
            'div',
            { className: 'msh-pane' },
            h('div', { className: 'msh-pane-head' }, h('span', null, t('content')), h('span', { className: 'msh-small' }, state.busy ? t('busy') : '')),
            h('div', { className: 'msh-content' }, h(FileContent, { t, file: state.file })),
          ),
        ),
      )
    }

    /* --------------------------- MCP tab --------------------------- */

    const MCP_STATUS_CLASS = {
      connected: 'msh-mcp-dot-ok',
      failed: 'msh-mcp-dot-bad',
      loading: 'msh-mcp-dot-warn',
      disabled: 'msh-mcp-dot-off',
      unknown: 'msh-mcp-dot-off',
    }

    function mcpStatusLabel(t, status) {
      if (status === 'connected') return t('mcpStatusConnected')
      if (status === 'failed') return t('mcpStatusFailed')
      if (status === 'loading') return t('mcpStatusLoading')
      if (status === 'disabled') return t('mcpStatusDisabled')
      return t('mcpStatusUnknown')
    }

    function mcpTarget(server) {
      if (server.transport === 'streamable-http') return server.url
      return [server.command, ...(server.args || [])].filter(Boolean).join(' ')
    }

    /** One server card: status capsule + config summary + tools + actions. */
    function McpCard(props) {
      const { server, t, onEdit, onTest, onToggle, onRemove, onAdopt, onTools, testing } = props
      const statusClass = MCP_STATUS_CLASS[server.status] || 'msh-mcp-dot-off'
      const target = mcpTarget(server)
      const locked = server.external && !server.managed
      return h(
        'div',
        { className: 'msh-mcp-card' },
        h(
          'div',
          { className: 'msh-mcp-head' },
          h('span', { className: 'msh-mcp-dot ' + statusClass, 'aria-hidden': true }),
          h(
            'span',
            { className: 'msh-mcp-status' },
            mcpStatusLabel(t, server.status),
            server.status === 'connected' ? ' · ' + server.toolCount + ' tools' : '',
          ),
          h(
            'span',
            { className: 'msh-row-actions' },
            // 这些处理器都要吃 server 对象：直接 onClick: onXxx 会把 DOM 事件当
            // 参数传进去，serverName 变 undefined，宿主只会报「缺少 name」。
            locked ? h(Btn, { kind: 'ghost', onClick: () => onAdopt(server) }, t('mcpAdopt')) : null,
            h(Btn, { kind: 'ghost', onClick: () => onTest(server), disabled: testing }, testing ? t('mcpTesting') : t('mcpTest')),
            h(Btn, { kind: 'ghost', onClick: () => onEdit(server), disabled: locked }, t('mcpEdit')),
            h(Btn, { kind: 'ghost', onClick: () => onToggle(server), disabled: locked }, server.enabled ? t('mcpDisable') : t('mcpEnable')),
            h(Btn, { kind: 'danger', onClick: () => onRemove(server) }, t('mcpRemove')),
          ),
        ),
        h(
          'div',
          { className: 'msh-mcp-name' },
          h('span', { className: 'msh-name-main' }, server.serverName),
          server.enabled ? null : h(Tag, { key: 'dis', warn: true }, t('mcpStatusDisabled')),
          locked ? h(Tag, { key: 'ext', warn: true }, server.legacy ? 'legacy' : 'external') : null,
          server.parseError ? h(Tag, { key: 'perr', warn: true }, 'parse error') : null,
        ),
        h('div', { className: 'msh-mcp-meta' }, server.transport + ' · ' + (target || '—')),
        server.parseError ? h('div', { className: 'msh-err' }, server.parseError) : null,
        h(
          'div',
          { className: 'msh-mcp-tools' },
          h(
            'button',
            { type: 'button', className: 'msh-mcp-tools-toggle', onClick: () => onTools(server) },
            t('mcpToolsOf') + '（' + server.toolCount + '）' + (server.toolCount && server.toolsCached ? ' · ' + t('mcpToolsCached') : ''),
          ),
        ),
      )
    }

    /**
     * Remove is destructive and requires the two-step confirm: the first click
     * arms the button for 3 seconds, only a second click inside the window
     * submits.
     */
    function McpRemoveConfirm(props) {
      const t = props.t
      const [armed, setArmed] = useState(false)
      useEffect(() => {
        if (!armed) return undefined
        const id = setTimeout(() => setArmed(false), 3000)
        return () => clearTimeout(id)
      }, [armed])
      return h(
        Modal,
        {
          size: 'panel-sm',
          title: t('mcpRemoveTitle'),
          ariaLabel: t('mcpRemove') + ' ' + props.server.serverName,
          onClose: props.onClose,
          closeLabel: t('close'),
        },
        h(
          'div',
          { className: 'msh-confirm' },
          h('span', { className: 'msh-confirm-icon', 'aria-hidden': true }, '!'),
          h(
            'div',
            { className: 'msh-confirm-body' },
            h('div', { className: 'msh-confirm-title' }, t('mcpRemoveAsk', { name: props.server.serverName })),
            h('div', { className: 'msh-confirm-text' }, t('mcpRemoveEffect')),
          ),
        ),
        h(
          'div',
          { className: 'msh-foot' },
          h(Btn, { onClick: props.onClose }, t('cancel')),
          armed
            ? h(Btn, { kind: 'danger', disabled: props.busy, onClick: props.onSubmit }, t('mcpRemoveAgain') + '（' + t('mcpRemoveArmed') + '）')
            : h(Btn, { kind: 'danger', onClick: () => setArmed(true) }, t('mcpRemove')),
        ),
      )
    }

    function McpDisableConfirm(props) {
      // 使用 t(...) 的组件必须本地声明 t：漏了就落到全局查找，浏览器里
      // ReferenceError 会把整个设置页崩成白屏。审计与用例都守着这一条。
      const t = props.t
      return h(
        Modal,
        {
          size: 'panel-sm',
          title: props.server.enabled ? t('mcpDisable') : t('mcpEnable'),
          ariaLabel: (props.server.enabled ? t('mcpDisable') : t('mcpEnable')) + ' ' + props.server.serverName,
          onClose: props.onClose,
          closeLabel: t('close'),
        },
        h('div', { className: 'msh-confirm' }, h('span', { className: 'msh-confirm-icon', 'aria-hidden': true }, 'i'), h('div', { className: 'msh-confirm-body' }, h('div', { className: 'msh-confirm-title' }, props.server.serverName), h('div', { className: 'msh-confirm-text' }, t('mcpDisableEffect')))),
        h(
          'div',
          { className: 'msh-foot' },
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(Btn, { kind: props.server.enabled ? 'danger' : 'primary', disabled: props.busy, onClick: props.onSubmit }, props.server.enabled ? t('mcpDisable') : t('mcpEnable')),
        ),
      )
    }

    /** Add / edit form. transport branches the fields. */
    function McpServerForm(props) {
      const t = props.t
      const editing = props.server || null
      const [name, setName] = useState(editing ? editing.serverName : '')
      const [transport, setTransport] = useState(editing ? editing.transport : 'stdio')
      const [command, setCommand] = useState(editing ? editing.command : '')
      const [args, setArgs] = useState(editing ? (editing.args || []).join('\n') : '')
      const [env, setEnv] = useState(
        editing
          ? Object.entries(editing.env || {}).map(([key, value]) => key + '=' + value).join('\n')
          : '',
      )
      const [cwd, setCwd] = useState(editing ? editing.cwd : '')
      const [url, setUrl] = useState(editing ? editing.url : '')
      const [headers, setHeaders] = useState(
        editing
          ? Object.entries(editing.headers || {}).map(([key, value]) => key + ': ' + value).join('\n')
          : '',
      )
      const [failStartup, setFailStartup] = useState(editing ? editing.failOnStartupError === true : false)

      const problems = []
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(name.trim())) problems.push(t('mcpFormNameRequired'))
      if (transport === 'stdio' && !command.trim()) problems.push(t('mcpFormCommandRequired'))
      if (transport === 'streamable-http' && !/^https?:\/\//i.test(url.trim())) problems.push(t('mcpFormUrlRequired'))

      const submit = () => {
        const body = {
          serverName: name.trim(),
          transport,
          failOnStartupError: failStartup,
        }
        if (transport === 'stdio') {
          body.command = command.trim()
          body.args = args
          body.env = env
          body.cwd = cwd.trim()
        } else {
          body.url = url.trim()
          body.headers = headers
        }
        props.onSubmit(body)
      }

      return h(
        Modal,
        {
          size: 'panel',
          title: editing ? t('mcpEditTitle') : t('mcpFormTitle'),
          ariaLabel: t('mcpAdd'),
          onClose: props.onClose,
          closeLabel: t('close'),
        },
        h(
          'div',
          { className: 'msh-form' },
          h(Field, { label: t('mcpFormName') }, h('input', { className: 'msh-input', value: name, onChange: (e) => setName(e.target.value), disabled: !!editing, placeholder: 'my-server' })),
          h(
            Field,
            { label: t('mcpFormTransport') },
            h(
              'div',
              { className: 'msh-tabs' },
              ['stdio', 'streamable-http'].map((key) =>
                h('button', { key, type: 'button', className: 'msh-tab' + (transport === key ? ' msh-tab-on' : ''), onClick: () => setTransport(key) }, key),
              ),
            ),
          ),
          transport === 'stdio'
            ? [
                h(Field, { key: 'cmd', label: t('mcpFormCommand'), wide: true }, h('input', { className: 'msh-input', value: command, onChange: (e) => setCommand(e.target.value), placeholder: 'npx 或 C:\\path\\to\\server.exe' })),
                h(Field, { key: 'args', label: t('mcpFormArgs'), wide: true }, h('textarea', { className: 'msh-input', rows: 3, value: args, onChange: (e) => setArgs(e.target.value), placeholder: '-y\nsome-package' })),
                h(Field, { key: 'env', label: t('mcpFormEnv'), wide: true }, h('textarea', { className: 'msh-input', rows: 3, value: env, onChange: (e) => setEnv(e.target.value), placeholder: 'API_KEY=${MY_API_KEY}' })),
                h(Field, { key: 'cwd', label: t('mcpFormCwd'), wide: true }, h('input', { className: 'msh-input', value: cwd, onChange: (e) => setCwd(e.target.value) })),
              ]
            : [
                h(Field, { key: 'url', label: t('mcpFormUrl'), wide: true }, h('input', { className: 'msh-input', value: url, onChange: (e) => setUrl(e.target.value), placeholder: 'https://example.com/mcp' })),
                h(Field, { key: 'hdr', label: t('mcpFormHeaders'), wide: true }, h('textarea', { className: 'msh-input', rows: 3, value: headers, onChange: (e) => setHeaders(e.target.value), placeholder: 'Authorization: Bearer ${MY_TOKEN}' })),
              ],
          h(
            'label',
            { className: 'msh-field msh-field-wide' },
            h(
              'span',
              { className: 'msh-label' },
              h('input', { type: 'checkbox', checked: failStartup, onChange: (e) => setFailStartup(e.target.checked), style: { width: 'auto', marginRight: 6 } }),
              t('mcpFormFailStartup'),
            ),
          ),
        ),
        problems.length ? h('div', { className: 'msh-err', style: { marginTop: 8 } }, problems[0]) : h('div', { className: 'msh-ok-note', style: { marginTop: 8 } }, t('mcpFormOk')),
        h(
          'div',
          { className: 'msh-foot' },
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(Btn, { kind: 'primary', disabled: problems.length > 0 || props.busy, onClick: submit }, t('mcpFormSubmit')),
        ),
      )
    }

    /** JSON import panel: parse preview before anything is written. */
    function McpImportPanel(props) {
      const t = props.t
      const [text, setText] = useState('')
      const [overwrite, setOverwrite] = useState(false)
      const parsed = useMemo(() => {
        try {
          const doc = JSON.parse(stripJsonc(text))
          let map = null
          if (doc && typeof doc === 'object' && !Array.isArray(doc)) {
            if (doc.mcpServers && typeof doc.mcpServers === 'object') map = doc.mcpServers
            else if (doc.servers && typeof doc.servers === 'object') map = doc.servers
            else if (doc.serverName || doc.command || doc.url) map = { [String(doc.serverName || 'imported')]: doc }
            else if (Object.values(doc).some((item) => item && typeof item === 'object' && (item.command || item.url))) map = doc
          }
          return map && typeof map === 'object' ? Object.keys(map) : null
        } catch {
          return null
        }
      }, [text])
      const bad = text.trim() !== '' && parsed === null
      return h(
        Modal,
        { size: 'panel', title: t('mcpImportTitle'), ariaLabel: t('mcpImport'), onClose: props.onClose, closeLabel: t('close') },
        h('textarea', { className: 'msh-input', rows: 10, value: text, onChange: (e) => setText(e.target.value), placeholder: t('mcpImportPlaceholder'), style: { fontFamily: 'ui-monospace, Consolas, monospace', minHeight: 160 } }),
        bad ? h('div', { className: 'msh-err', style: { marginTop: 8 } }, t('mcpImportNoEntries')) : null,
        parsed && parsed.length ? h('div', { className: 'msh-ok-note', style: { marginTop: 8 } }, t('mcpImportParse') + '：' + parsed.join('、')) : null,
        h(
          'label',
          { className: 'msh-field msh-field-wide', style: { marginTop: 8 } },
          h(
            'span',
            { className: 'msh-label' },
            h('input', { type: 'checkbox', checked: overwrite, onChange: (e) => setOverwrite(e.target.checked), style: { width: 'auto', marginRight: 6 } }),
            t('mcpImportOverwrite'),
          ),
        ),
        h(
          'div',
          { className: 'msh-foot' },
          h(Btn, { onClick: props.onClose }, t('close')),
          h(Btn, { kind: 'primary', disabled: !parsed || !parsed.length || props.busy, onClick: () => props.onSubmit(text, overwrite) }, t('mcpImportSubmit')),
        ),
      )
    }

    /** Per-server tools dialog (live first, cache fallback labelled non-live). */
    function McpToolsPanel(props) {
      const t = props.t
      const [data, setData] = useState(null)
      const load = useCallback(async () => {
        try {
          setData(await get('/mcp/tools?name=' + encodeURIComponent(props.server.serverName)))
        } catch (caught) {
          setData({ serverName: props.server.serverName, source: 'error', tools: [], note: String((caught && caught.message) || caught) })
        }
      }, [props.server.serverName])
      useEffect(() => {
        load()
      }, [load])
      return h(
        Modal,
        { size: 'panel', title: t('mcpServerToolsTitle') + ' · ' + props.server.serverName, ariaLabel: t('mcpServerToolsTitle'), onClose: props.onClose, closeLabel: t('close') },
        !data
          ? h('div', { className: 'msh-note' }, t('loading'))
          : [
              h('div', { key: 's', className: 'msh-small' }, (data.source === 'live' ? t('mcpToolsLive') : data.source === 'cache' ? t('mcpToolsCached') + (data.cachedAt ? ' · ' + formatTime(data.cachedAt) : '') : '') + (data.note ? ' — ' + data.note : '')),
              data.tools && data.tools.length
                ? h(
                    'div',
                    { key: 'l', className: 'msh-list-flat', style: { marginTop: 8 } },
                    data.tools.map((tool) =>
                      h(
                        'div',
                        { key: tool.name, className: 'msh-mcp-tool' },
                        h('span', { className: 'msh-mono' }, tool.name),
                        tool.description ? h('span', { className: 'msh-small' }, tool.description.slice(0, 200)) : null,
                      ),
                    ),
                  )
                : h('div', { key: 'e', className: 'msh-note', style: { marginTop: 8 } }, t('mcpToolsNone')),
            ],
        h('div', { className: 'msh-foot' }, h(Btn, { kind: 'ghost', onClick: load, disabled: !data }, t('refresh')), h(Btn, { onClick: props.onClose }, t('close'))),
      )
    }

    /**
     * The whole MCP tab: stats + managed cards + external rows + dialogs.
     * 弹框状态与「刷新」由页面层持有，好让工具条和本机 / 市场一样排在页签行；
     * reloadToken 变化即重新拉取一次列表。
     */
    function McpPage(props) {
      const t = props.t
      const run = props.run
      const modal = props.modal
      const setModal = props.setModal
      const [view, setView] = useState(null)
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [testing, setTesting] = useState('')

      const load = useCallback(async () => {
        setBusy(true)
        setError('')
        try {
          setView(await get('/mcp/servers'))
        } catch (caught) {
          setError(String((caught && caught.message) || caught))
        } finally {
          setBusy(false)
        }
      }, [])

      useEffect(() => {
        load()
      }, [load, props.reloadToken])

      const cardProps = {
        t,
        testing: false,
        onEdit: (server) => setModal({ type: 'edit', server }),
        onTest: (server) => {
          setTesting(server.serverName)
          run(t('mcpTest'), () => post('/mcp/test', { name: server.serverName }))
            .then(() => load())
            .catch(() => {})
            .finally(() => setTesting(''))
        },
        onToggle: (server) => setModal({ type: 'toggle', server }),
        onRemove: (server) => setModal({ type: 'remove', server }),
        onAdopt: (server) => run(t('mcpAdopt'), () => post('/mcp/adopt', { name: server.serverName })).then(() => load()).catch(() => {}),
        onTools: (server) => setModal({ type: 'tools', server }),
      }

      const servers = view ? view.servers : []
      const external = view ? view.external : []

      return h(
        'div',
        null,
        h('div', { className: 'msh-intro' }, t('mcpIntro')),
        view
          ? h(
              'div',
              { className: 'msh-stats', style: { marginTop: 8 } },
              h('span', { className: 'msh-chip' }, t('mcpStatsServers') + ' ', h('b', null, String(view.counts.managed))),
              h('span', { className: 'msh-chip' }, t('mcpStatsConnected') + ' ', h('b', null, String(view.counts.connected))),
              h('span', { className: 'msh-chip' }, t('mcpStatsTools') + ' ', h('b', null, String(view.counts.tools))),
              h('span', { className: 'msh-small', title: view.patchFile }, t('mcpPatchFile') + '：' + view.patchFile),
            )
          : h('span', { className: 'msh-chip' }, busy ? t('loading') : t('noScan')),
        error ? h(Banner, { title: t('failed'), message: error, error: true }) : null,
        h(
          'div',
          { className: 'msh-cards', style: { marginTop: 10 } },
          servers.map((server) => h(McpCard, { key: server.serverName, server, ...cardProps, testing: testing === server.serverName })),
        ),
        !busy && view && servers.length === 0 ? h('div', { className: 'msh-note', style: { marginTop: 10 } }, t('empty')) : null,
        external.length
          ? [
              h('div', { key: 'h', className: 'msh-section', style: { marginTop: 16 } }, t('mcpExternalTitle')),
              h('div', { key: 'i', className: 'msh-hint' }, t('mcpExternalIntro')),
              h(
                'div',
                { key: 'l', className: 'msh-cards', style: { marginTop: 8 } },
                external.map((server) => h(McpCard, { key: server.serverName + '-ext', server, ...cardProps, testing: testing === server.serverName })),
              ),
            ]
          : null,

        modal && modal.type === 'add'
          ? h(McpServerForm, { t, busy, onClose: () => setModal(null), onSubmit: (body) => run(t('mcpAdd'), () => post('/mcp/create', { server: body })).then(async () => { setModal(null); await load() }).catch(() => {}) })
          : null,
        modal && modal.type === 'edit'
          ? h(McpServerForm, { t, server: modal.server, busy, onClose: () => setModal(null), onSubmit: (body) => run(t('mcpEdit'), () => post('/mcp/update', { name: modal.server.serverName, server: body })).then(async () => { setModal(null); await load() }).catch(() => {}) })
          : null,
        modal && modal.type === 'import'
          ? h(McpImportPanel, {
              t,
              busy,
              onClose: () => setModal(null),
              onSubmit: (json, overwrite) =>
                run(t('mcpImport'), () => post('/mcp/import', { json, overwrite }))
                  .then(async (data) => {
                    setModal(null)
                    await load()
                    // 成功不播报；逐条失败仍要说出来，否则用户以为都写进去了。
                    if (data && Array.isArray(data.results)) {
                      const bad = data.results.filter((row) => !row.ok)
                      if (bad.length) setError(t('mcpImportResults') + '\n' + bad.map((row) => '✕ ' + row.name + '：' + row.error).join('\n'))
                    }
                  })
                  .catch(() => {}),
            })
          : null,
        modal && modal.type === 'remove'
          ? h(McpRemoveConfirm, {
              t,
              server: modal.server,
              busy,
              onClose: () => setModal(null),
              onSubmit: () => run(t('mcpRemove'), () => post('/mcp/remove', { name: modal.server.serverName })).then(async () => { setModal(null); await load() }).catch(() => {}),
            })
          : null,
        modal && modal.type === 'toggle'
          ? h(McpDisableConfirm, {
              t,
              server: modal.server,
              busy,
              onClose: () => setModal(null),
              onSubmit: () =>
                run(modal.server.enabled ? t('mcpDisable') : t('mcpEnable'), () => post(modal.server.enabled ? '/mcp/disable' : '/mcp/enable', { name: modal.server.serverName }))
                  .then(async () => { setModal(null); await load() })
                  .catch(() => {}),
            })
          : null,
        modal && modal.type === 'tools'
          ? h(McpToolsPanel, { t, server: modal.server, onClose: () => setModal(null) })
          : null,
      )
    }

    /* --------------------------- cards --------------------------- */

    /** The install / remove actions that make sense for one scanned skill. */
    function ActionButtons(props) {
      const { item, t, stop } = props
      const wrap = (handler) => (event) => {
        if (stop && event && typeof event.stopPropagation === 'function') event.stopPropagation()
        handler()
      }
      const buttons = []
      if (item.isDshCopy) {
        buttons.push(h(Btn, { key: 'un', kind: 'ghost', title: t('uninstallHintSkill'), onClick: wrap(() => props.onUninstallDsh(item)) }, t('uninstallDsh')))
        buttons.push(
          h(Btn, { key: 'rm', kind: 'danger', title: t('removeSkillHint'), onClick: wrap(() => props.onRemove(item)) }, t('remove')),
        )
      } else {
        buttons.push(
          h(
            Btn,
            {
              key: 'in',
              kind: 'ghost',
              title: item.inDsh ? t('installedDsh') : t('installHintSkill'),
              onClick: wrap(() => props.onInstallDsh(item)),
            },
            t('installDsh'),
          ),
        )
        buttons.push(h(Btn, { key: 'to', kind: 'ghost', title: t('installTo'), onClick: wrap(() => props.onInstallTo(item)) }, t('installTo')))
        buttons.push(
          h(Btn, { key: 'rm', kind: 'danger', title: t('removeSkillHint'), onClick: wrap(() => props.onRemove(item)) }, t('remove')),
        )
      }
      buttons.push(h(Btn, { key: 'de', kind: 'ghost', onClick: wrap(() => props.onDetail(item)) }, t('detail')))
      return h('div', { className: 'msh-row-actions' }, buttons)
    }

    function ItemCard(props) {
      const { item, t } = props
      const flags = []
      if (item.readOnly) flags.push(h(Tag, { key: 'ro', warn: true }, t('flagReadOnly')))
      if (item.live) flags.push(h(Tag, { key: 'live', on: true }, t('flagLive')))
      if (item.inDsh) flags.push(h(Tag, { key: 'dsh', on: true }, t('installedDsh')))
      const avatar = avatarFor(item.name)
      return h(
        'div',
        {
          className: 'msh-card',
          role: 'button',
          tabIndex: 0,
          onClick: () => props.onDetail(item),
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              props.onDetail(item)
            }
          },
        },
        h(
          'div',
          { className: 'msh-card-head' },
          h('span', { className: 'msh-avatar', style: { width: 28, height: 28, borderRadius: 8, fontSize: 12, background: avatar.background }, 'aria-hidden': true }, avatar.letter),
          h('span', { className: 'msh-card-title', title: item.name }, item.name),
          h('span', { className: 'msh-badge msh-badge-skill' }, 'SKILL'),
        ),
        h(
          'div',
          { className: 'msh-card-meta' },
          flags,
          item.client ? h('span', { className: 'msh-tag' }, item.client) : null,
        ),
        h('div', { className: 'msh-card-body' }, item.description || t('dash')),
        h('div', { className: 'msh-mono', title: item.dir }, item.dir),
        h(
          'div',
          { className: 'msh-card-foot' },
          h('span', { className: 'msh-small' }, item.project || item.sourceName || ''),
          h(ActionButtons, {
            item,
            t,
            stop: true,
            onDetail: props.onDetail,
            onInstallDsh: props.onInstallDsh,
            onUninstallDsh: props.onUninstallDsh,
            onInstallTo: props.onInstallTo,
            onRemove: props.onRemove,
          }),
        ),
      )
    }

    function ItemRow(props) {
      const { item, t } = props
      const flags = []
      if (item.readOnly) flags.push(h(Tag, { key: 'ro', warn: true }, t('flagReadOnly')))
      if (item.live) flags.push(h(Tag, { key: 'live', on: true }, t('flagLive')))
      if (item.inDsh) flags.push(h(Tag, { key: 'dsh', on: true }, t('installedDsh')))
      return h(
        'div',
        { className: 'msh-row' },
        h('span', { className: 'msh-badge msh-badge-skill' }, 'SKILL'),
        h(
          'div',
          { className: 'msh-name' },
          h('span', { className: 'msh-name-main', title: item.name }, item.name),
          item.client ? h('span', { className: 'msh-tag' }, item.client) : null,
          flags,
        ),
        h(
          'div',
          { className: 'msh-sub' },
          h('div', { className: 'msh-sub-line', title: item.description }, item.description || item.dir),
          h('div', { className: 'msh-mono', title: item.dir }, item.dir),
        ),
        h(ActionButtons, {
          item,
          t,
          stop: false,
          onDetail: props.onDetail,
          onInstallDsh: props.onInstallDsh,
          onUninstallDsh: props.onUninstallDsh,
          onInstallTo: props.onInstallTo,
          onRemove: props.onRemove,
        }),
      )
    }

    function MarketCard(props) {
      const { row, t } = props
      return h(
        'div',
        {
          className: 'msh-card',
          role: 'button',
          tabIndex: 0,
          onClick: () => props.onOpen(row),
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              props.onOpen(row)
            }
          },
        },
        h(
          'div',
          { className: 'msh-card-head' },
          h('span', { className: 'msh-avatar', style: { width: 28, height: 28, borderRadius: 8, fontSize: 12, background: avatarFor(row.title || row.name).background }, 'aria-hidden': true }, avatarFor(row.title || row.name).letter),
          h('span', { className: 'msh-card-title', title: row.title || row.name }, row.title || row.name),
          h('span', { className: 'msh-badge msh-badge-skill' }, 'SKILL'),
        ),
        h(
          'div',
          { className: 'msh-card-meta' },
          row.installed ? h(Tag, { on: true }, t('flagInstalled')) : null,
          row.files ? h('span', { className: 'msh-tag' }, row.files + ' 文件') : null,
          row.version ? h('span', { className: 'msh-tag' }, 'v' + row.version) : null,
        ),
        h('div', { className: 'msh-card-body' }, row.description || t('dash')),
        h(
          'div',
          { className: 'msh-card-foot' },
          h('span', { className: 'msh-small', title: row.source }, row.source),
          h(Btn, { kind: 'primary', onClick: (event) => { event.stopPropagation(); props.onInstall(row) } }, t('install')),
        ),
      )
    }

    /* --------------------------- page --------------------------- */

    function HubPage(props) {
      const t = props.t
      const [tab, setTab] = useState('local')
      const [view, setView] = useState(null)
      const [targets, setTargets] = useState([])
      const [busy, setBusy] = useState(false)
      const [error, setError] = useState('')
      const [query, setQuery] = useState('')
      // 类型切换（全部 / 技能）已去掉：MCP 独立成页签后，本页只剩技能一种条目。
      const [scopeId, setScopeId] = useState('all')
      const [activeSourceId, setActiveSourceId] = useState('')
      const [sort, setSort] = useState('scope')
      const [mode, setMode] = useState(() => {
        try {
          const saved = localStorage.getItem(VIEW_KEY)
          return saved === 'list' || saved === 'cards' ? saved : 'cards'
        } catch {
          return 'cards'
        }
      })
      const [modal, setModal] = useState(null)
      const [detail, setDetail] = useState(null)
      /** 安装视图（面板内嵌，替代安装弹框）：kind = 'dsh' | 'to'。 */
      const [installView, setInstallView] = useState(null)

      const [market, setMarket] = useState(null)
      const [marketQuery, setMarketQuery] = useState('')
      const [marketBusy, setMarketBusy] = useState(false)
      const [marketError, setMarketError] = useState('')

      /**
       * MCP 页签的工具条由页面层持有，才能和本机 / 市场一样排在页签同一行；
       * McpPage 只负责数据与卡片。reloadToken 递增即触发一次重新拉取。
       */
      const [mcpModal, setMcpModal] = useState(null)
      const [mcpReload, setMcpReload] = useState(0)

      /**
       * One scan-and-refresh pass.
       *
       * This must NOT depend on `targets`: it writes `setTargets(nextTargets)`
       * itself, so listing `targets` in the deps rebuilt the callback on every
       * pass, which re-fired the `useEffect(() => refresh(), [refresh])` below
       * and looped forever. That left `busy` almost permanently true, which is
       * why the remove dialog's danger button stayed disabled ("处理中…").
       * The previous targets only served as a fallback, so read them through a
       * ref instead of capturing the state value.
       */
      const targetsRef = useRef([])
      useEffect(() => {
        targetsRef.current = targets
      }, [targets])

      const refresh = useCallback(async () => {
        setBusy(true)
        setError('')
        try {
          const data = await get('/scan')
          let nextTargets = targetsRef.current
          try {
            const next = await get('/targets')
            nextTargets = next.targets || []
          } catch {
            /* keep whatever we had */
          }
          setView(data)
          setTargets(nextTargets)
        } catch (caught) {
          setError(String((caught && caught.message) || caught))
        } finally {
          setBusy(false)
        }
      }, [])

      const loadMarket = useCallback(async (options) => {
        setMarketBusy(true)
        setMarketError('')
        try {
          const sources = await get('/market/sources')
          const enabled = (sources.sources || []).filter((s) => s.enabled)
          const needs = enabled.filter((s) => s.status === 'never' || (options && options.sync))
          const results = []
          for (const source of needs) {
            try {
              const sync = await post('/market/sync', { id: source.id })
              results.push(...(sync.results || []))
            } catch (caught) {
              results.push({ id: source.id, label: source.label, error: String((caught && caught.message) || caught), counts: {} })
            }
          }
          const browse = await get('/market/browse')
          setMarket({ sources: browse.sources || sources.sources, items: browse.items || [], totals: browse.total, syncResults: results })
          if (results.some((row) => row.error)) setMarketError(results.filter((row) => row.error).map((row) => row.label + '：' + row.error).join('\n'))
        } catch (caught) {
          setMarketError(String((caught && caught.message) || caught))
        } finally {
          setMarketBusy(false)
        }
      }, [])

      useEffect(() => {
        refresh()
      }, [refresh])

      useEffect(() => {
        if (tab === 'market' && !market && !marketBusy) loadMarket()
      }, [tab, market, marketBusy, loadMarket])

      // 成功不播报：列表刷新本身就是结果。只有真出问题（移除后仍在别处存在、
      // 或调用失败）才占用顶部横幅。
      const run = useCallback(
        async (label, action) => {
          setBusy(true)
          setError('')
          try {
            const data = await action()
            // Removal must prove itself: say plainly whether the row is gone, and
            // name any same-named entry that still lives in another file.
            if (data && typeof data === 'object' && data.gone === false) {
              throw new Error(t('removeNotGone') + '\n' + JSON.stringify(data, null, 1))
            }
            if (data && typeof data === 'object' && Array.isArray(data.remaining) && data.remaining.length) {
              const note = t('removeRemainingNote', { n: String(data.remaining.length) }) + '\n' + data.remaining.map((row) => '· ' + (row.sourceName || '') + ' — ' + (row.file || '')).join('\n')
              setError(label + ' · ' + note)
            }
            const fresh = await get('/scan')
            setView(fresh)
            return data
          } catch (caught) {
            setError(label + ' ✕ ' + String((caught && caught.message) || caught))
            throw caught
          } finally {
            setBusy(false)
          }
        },
        [],
      )

      const rememberMode = (next) => {
        setMode(next)
        try {
          localStorage.setItem(VIEW_KEY, next)
        } catch {
          /* private mode: keep it for this session only */
        }
      }

      const openDetail = useCallback(async (item) => {
        setBusy(true)
        setError('')
        try {
          setDetail({ kind: 'local', item, data: await get('/detail?id=' + encodeURIComponent(item.id)) })
        } catch (caught) {
          setError(String((caught && caught.message) || caught))
        } finally {
          setBusy(false)
        }
      }, [])

      const openMarketPreview = useCallback(async (row) => {
        setBusy(true)
        setError('')
        try {
          setDetail({ kind: 'market', item: row, data: await get('/market/preview?id=' + encodeURIComponent(row.marketId)) })
        } catch (caught) {
          setError(String((caught && caught.message) || caught))
        } finally {
          setBusy(false)
        }
      }, [])

      const items = useMemo(() => {
        if (!view) return []
        const needle = query.trim().toLowerCase()
        let list = view.items.filter((item) => {
          // Group-first: nothing outside the opened source is ever listed.
          if (activeSourceId && item.sourceId !== activeSourceId) return false
          if (!needle) return true
          return [item.name, item.project, item.file, item.dir, item.summary, item.description, item.formatLabel, item.transport]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(needle)
        })
        list = list.slice()
        if (sort === 'name' || activeSourceId) list.sort((a, b) => String(a.name).localeCompare(String(b.name)))
        else if (sort === 'time') list.sort((a, b) => Number(b.mtimeMs || 0) - Number(a.mtimeMs || 0))
        else list.sort((a, b) => (String(a.project) + String(a.name)).localeCompare(String(b.project) + String(b.name)))
        return list
      }, [view, query, sort, activeSourceId])

      const activeSource = useMemo(
        () => (view && view.sources ? view.sources.find((source) => source.sourceId === activeSourceId) : undefined),
        [view, activeSourceId],
      )

      const groups = useMemo(() => {
        if (!items.length) return []
        if (activeSourceId || sort !== 'scope') return [{ label: '', items }]
        const map = new Map()
        for (const item of items) {
          const list = map.get(item.project) || []
          list.push(item)
          map.set(item.project, list)
        }
        return Array.from(map.values()).map((list) => ({ label: list[0].project, items: list }))
      }, [items, sort, activeSourceId])

      const randomEmpty = null
      const visibleSources = useMemo(() => {
        if (!view) return []
        const needle = query.trim().toLowerCase()
        return view.sources.filter((source) => {
          // 空分组照常显示：界面上没有「显示空分组」开关。
          if (!needle) return true
          return [source.short, source.label, source.pathDisplay, source.path, source.client]
            .filter(Boolean)
            .join(' ')
            .toLowerCase()
            .includes(needle)
        })
      }, [view, query])

      const marketItems = useMemo(() => {
        if (!market) return []
        const needle = marketQuery.trim().toLowerCase()
        // 不按类型筛：市场里除技能外只有「源失败」说明行，筛掉它等于藏掉报错。
        return market.items.filter((row) => {
          if (!needle) return true
          return [row.name, row.title, row.description, row.source].filter(Boolean).join(' ').toLowerCase().includes(needle)
        })
      }, [market, marketQuery])

      const skillTargets = useMemo(() => targets.filter((target) => target.kind === 'skill'), [targets])

      const cardProps = {
        t,
        onDetail: openDetail,
        onInstallDsh: (item) => setInstallView({ kind: 'dsh', item }),
        onUninstallDsh: (item) => setModal({ type: 'uninstallDsh', item }),
        onInstallTo: (item) => setInstallView({ kind: 'to', item }),
        onRemove: (item) => setModal({ type: 'remove', item }),
      }

      /** A removed row must not stay on screen anywhere: close the detail that shows it. */
      const afterRemoval = (removed) => {
        if (removed && removed.gone === false) return false
        setDetail(null)
        return true
      }

      return h(
        'div',
        { className: 'msh-root' },
        h('style', { dangerouslySetInnerHTML: { __html: STYLE } }),

        h(
          'div',
          { className: 'msh-head' },
          h('div', null, h('div', { className: 'msh-title' }, t('title')), h('div', { className: 'msh-intro' }, t('intro'))),
          h(
            'div',
            { className: 'msh-actions' },
            h('div', { className: 'msh-tabs' },
              h('button', { type: 'button', className: 'msh-tab' + (tab === 'local' ? ' msh-tab-on' : ''), onClick: () => setTab('local') }, t('tabLocal')),
              h('button', { type: 'button', className: 'msh-tab' + (tab === 'mcp' ? ' msh-tab-on' : ''), onClick: () => setTab('mcp') }, t('tabMcp')),
              h('button', { type: 'button', className: 'msh-tab' + (tab === 'market' ? ' msh-tab-on' : ''), onClick: () => setTab('market') }, t('tabMarket')),
            ),
            // 三个页签的动作统一排在页签同一行、按各自顺序紧随其后；
            // MCP 之前把按钮放在正文里，视觉上比另起一行，现与其他两页一致。
            ...(tab === 'local'
              ? [
                  // 这几个是普通工具条动作，不加颜色，避免抢页面主操作的视觉权重。
                  h(Btn, { key: 'scan', onClick: refresh, disabled: busy }, t('scan') + (busy ? ' · ' + t('busy') : '')),
                  h(Btn, { key: 'add', onClick: () => setModal({ type: 'skill' }) }, t('addSkill')),
                  h(Btn, { key: 'upload', onClick: () => setModal({ type: 'upload' }) }, t('upload')),
                  h(Btn, { key: 'trash', onClick: () => setModal({ type: 'trash' }) }, t('trash')),
                  h(Btn, { key: 'paths', kind: 'ghost', onClick: () => setModal({ type: 'scanPaths' }) }, t('sourcesConfig')),
                ]
              : tab === 'mcp'
                ? [
                    h(Btn, { key: 'mcpAdd', onClick: () => setMcpModal({ type: 'add' }), disabled: busy }, t('mcpAdd')),
                    h(Btn, { key: 'mcpImport', onClick: () => setMcpModal({ type: 'import' }), disabled: busy }, t('mcpImport')),
                    h(Btn, { key: 'mcpRefresh', kind: 'ghost', onClick: () => setMcpReload((n) => n + 1), disabled: busy }, busy ? t('mcpRefreshBusy') : t('mcpRefresh')),
                  ]
                : [
                    h(Btn, { key: 'mktSync', onClick: () => loadMarket({ sync: true }), disabled: marketBusy }, marketBusy ? t('marketSyncing') : t('marketSyncAll')),
                    h(Btn, { key: 'mktSources', kind: 'ghost', onClick: () => setModal({ type: 'sources' }) }, t('sources')),
                  ]),
          ),
        ),

        error ? h(Banner, { title: t('failed'), message: error, error: true }) : null,

        tab === 'local'
          ? installView
            ? // 安装视图：替换整个列表区（面板内嵌，与其它 UI 零重叠）。
              installView.kind === 'dsh'
              ? h(InstallDshPanel, {
                  t,
                  item: installView.item,
                  dshTargets: (targets || []).filter((target) => target.kind === 'skill' && target.dsh),
                  busy,
                  onClose: () => setInstallView(null),
                  onSubmit: (body) => run(t('installDsh'), () => post('/install/dsh', body)).then(() => setInstallView(null)).catch(() => {}),
                })
              : h(InstallToPanel, {
                  t,
                  item: installView.item,
                  targets: skillTargets,
                  busy,
                  onClose: () => setInstallView(null),
                  onSubmit: (body) => run(t('installTo'), () => post('/install', body)).then(() => setInstallView(null)).catch(() => {}),
                })
            : h(
              'div',
              null,
              view
                ? h(
                    'div',
                    { className: 'msh-stats' },
                    h('span', { className: 'msh-chip' }, t('projects') + ' ', h('b', null, view.counts.projects)),
                    h('span', { className: 'msh-chip' }, t('groupOf') + ' ', h('b', null, view.counts.sources)),
                    h('span', { className: 'msh-chip' }, t('skillCount') + ' ', h('b', null, view.counts.skills)),
                    h('span', { className: 'msh-chip' }, t('liveCount') + ' ', h('b', null, view.counts.skills + ' / ' + view.counts.liveSkills)),
                  )
                : h('span', { className: 'msh-chip' }, busy ? t('scanning') : t('noScan')),

              activeSource
                ? h(
                    'div',
                    null,
                    h(Crumb, {
                      backLabel: t('groupBack'),
                      onBack: () => setActiveSourceId(''),
                      avatar: avatarFor(activeSource.short),
                      title: activeSource.short,
                      meta: (activeSource.count || 0) + ' ' + t('groupSkills') + ' · ' + (activeSource.pathDisplay || ''),
                    }),
                    h(
                      'div',
                      { className: 'msh-bar', style: { marginTop: 10 } },
                      h('input', { className: 'msh-input', placeholder: t('search'), value: query, onChange: (event) => setQuery(event.target.value) }),
                      h(
                        'div',
                        { className: 'msh-tabs' },
                        ['list', 'cards'].map((key) =>
                          h('button', { key, type: 'button', className: 'msh-tab' + (mode === key ? ' msh-tab-on' : ''), onClick: () => rememberMode(key) }, key === 'list' ? t('viewList') : t('viewCards')),
                        ),
                      ),
                      h(
                        'select',
                        { className: 'msh-select', value: sort, onChange: (event) => setSort(event.target.value) },
                        h('option', { value: 'scope' }, t('sortName')),
                        h('option', { value: 'time' }, t('sortTime')),
                      ),
                      h('span', { className: 'msh-small' }, items.length + ' / ' + (activeSource.count || 0)),
                    ),
                    mode === 'cards'
                      ? h('div', { className: 'msh-cards', style: { marginTop: 10 } }, items.map((item) => h(ItemCard, { key: item.id, item, ...cardProps })))
                      : h('div', { className: 'msh-list', style: { marginTop: 10 } }, items.map((item) => h(ItemRow, { key: item.id, item, ...cardProps }))),
                    !busy && items.length === 0 ? h('div', { className: 'msh-note', style: { marginTop: 10 } }, t('empty')) : null,
                  )
                : h(
                    'div',
                    null,
                    h('div', { className: 'msh-intro', style: { marginTop: 2 } }, t('groupIntro')),
                    h(
                      'div',
                      { className: 'msh-bar', style: { marginTop: 10 } },
                      h('input', { className: 'msh-input', placeholder: t('search'), value: query, onChange: (event) => setQuery(event.target.value) }),
                      h('span', { className: 'msh-small' }, visibleSources.length + ' / ' + (view ? view.sources.length : 0) + ' ' + t('groupOf')),
                    ),
                    h(
                      'div',
                      { className: 'msh-sources', style: { marginTop: 12 } },
                      visibleSources.map((source) =>
                        h(SourceCard, {
                          key: source.sourceId,
                          source,
                          t,
                          active: false,
                          onOpen: (row) => {
                            setActiveSourceId(row.sourceId)
                            setQuery('')
                          },
                        }),
                      ),
                    ),
                    !busy && view && visibleSources.length === 0 ? h('div', { className: 'msh-note', style: { marginTop: 10 } }, t('empty')) : null,
                  ),

              view && view.notices && view.notices.length
                ? h(
                    'div',
                    { className: 'msh-list-flat', style: { marginTop: 10 } },
                    h('div', { className: 'msh-section' }, t('notices')),
                    view.notices.slice(0, 12).map((note, index) => h('div', { key: note.file + index, className: 'msh-note' }, note.file + ' — ' + note.error)),
                  )
                : null,
            )
          : tab === 'mcp'
            ? h(McpPage, { t, run, modal: mcpModal, setModal: setMcpModal, reloadToken: mcpReload })
            : h(
                'div',
                null,
                h('div', { className: 'msh-intro' }, t('marketIntro')),
              market && market.sources
                ? h(
                    'div',
                    { className: 'msh-stats', style: { marginTop: 8 } },
                    market.sources.map((source) =>
                      h(
                        'span',
                        { key: source.id, className: 'msh-chip', title: (source.lastSyncAt ? formatTime(source.lastSyncAt) : t('marketStatusNever')) + (source.error ? ' · ' + source.error : '') },
                        source.label + ' · ' + (source.enabled ? '' : t('marketSourceDisable') + ' · ') + (source.counts && source.counts.skills ? String(source.counts.skills) : source.status === 'never' ? t('marketStatusNever') : source.status === 'error' ? t('marketStatusError') : t('marketStatusOk')),
                      ),
                    ),
                  )
                : null,
              marketError ? h('div', { className: 'msh-note', style: { marginTop: 8 } }, marketError) : null,
              h(
                'div',
                { className: 'msh-bar', style: { marginTop: 10 } },
                h('input', { className: 'msh-input', placeholder: t('search'), value: marketQuery, onChange: (event) => setMarketQuery(event.target.value) }),
                h('span', { className: 'msh-small' }, (marketItems.length || 0) + ' ' + t('marketCount') + (market && market.totals !== undefined ? ' / ' + market.totals : '')),
                marketBusy ? h('span', { className: 'msh-small' }, t('busy')) : null,
              ),
              h(
                'div',
                { className: 'msh-cards', style: { marginTop: 10 } },
                marketItems.map((row) =>
                  row.kind === 'error'
                    ? h('div', { key: row.sourceId + row.source, className: 'msh-note' }, row.source + '：' + row.description)
                    : h(MarketCard, { key: row.marketId, row, t, onOpen: openMarketPreview, onInstall: (item) => setModal({ type: 'install', item }) }),
                ),
              ),
              !marketBusy && market && marketItems.length === 0 ? h('div', { className: 'msh-note', style: { marginTop: 10 } }, t('marketEmpty')) : null,
              !market && !marketBusy ? h('div', { className: 'msh-note', style: { marginTop: 10 } }, t('loading')) : null,
            ),

        modal && modal.type === 'skill'
          ? h(SkillForm, { t, targets: skillTargets, busy, onClose: () => setModal(null), onSubmit: (body) => run(t('addSkill'), () => post('/skill/create', body)).then(() => setModal(null)).catch(() => {}) })
          : null,
        modal && modal.type === 'upload'
          ? h(UploadForm, { t, skillTargets, busy, onClose: () => setModal(null), onSubmit: (label, action) => run(label, action).then(() => setModal(null)).catch(() => {}) })
          : null,
        modal && modal.type === 'trash' ? h(TrashPanel, { t, onClose: () => setModal(null), run }) : null,
        modal && modal.type === 'scanPaths' ? h(ScanPathsPanel, { t, onClose: () => setModal(null), run }) : null,
        modal && modal.type === 'sources'
          ? h(SourcesPanel, {
              t,
              onClose: () => setModal(null),
              run,
              onSynced: () => {
                setMarket(null)
                loadMarket({ sync: true })
              },
            })
          : null,
        modal && modal.type === 'install'
          ? h(InstallPanel, {
              t,
              row: modal.item,
              targets: skillTargets,
              busy,
              onClose: () => setModal(null),
              onSubmit: (body) =>
                run(t('install'), () => post('/market/install', body))
                  .then(() => {
                    setModal(null)
                    setMarket(null)
                    loadMarket()
                  })
                  .catch(() => {}),
            })
          : null,
        modal && modal.type === 'uninstallDsh'
          ? h(RemoveConfirm, {
              t,
              item: modal.item,
              busy,
              hint: t('uninstallHintSkill'),
              label: t('uninstallDsh'),
              onClose: () => setModal(null),
              onSubmit: () =>
                run(t('uninstallDsh'), () => post('/uninstall/dsh', { id: modal.item.id }))
                  .then((data) => {
                    if (afterRemoval(data)) setModal(null)
                  })
                  .catch(() => {}),
            })
          : null,
        modal && modal.type === 'remove'
          ? h(RemoveConfirm, {
              t,
              item: modal.item,
              busy,
              onClose: () => setModal(null),
              onSubmit: () =>
                run(t('removedSkillOk'), () => post('/skill/remove', { id: modal.item.id }))
                  .then((data) => {
                    if (afterRemoval(data)) setModal(null)
                  })
                  .catch(() => {}),
            })
          : null,

        detail
          ? detail.kind === 'local'
              ? h(DetailPanel, {
                  t,
                  detail,
                  busy,
                  onClose: () => setDetail(null),
                })
              : h(MarketDetailPanel, { t, detail, busy, onClose: () => setDetail(null), onInstall: (row) => setModal({ type: 'install', item: row }) })
          : null,
      )
    }

    /* --------------------------- detail panels --------------------------- */

    function DetailPanel(props) {
      const t = props.t
      const data = props.detail.data
      const item = data.item
      const [copied, setCopied] = useState('')

      const copy = (text) => {
        setCopied(t('copied') + '：' + String(text || '').slice(0, 100))
        try {
          navigator.clipboard.writeText(text || '')
        } catch {
          /* the pane above still shows the text */
        }
      }

      return h(
        Modal,
        {
          size: 'panel',
          title: [h('span', null, t('detail') + ' · ' + item.name), item.readOnly ? h(Tag, { key: 'ro', warn: true }, t('flagReadOnly')) : null],
          onClose: props.onClose,
          closeLabel: t('close'),
        },
        h(SplitDetail, {
          t,
          signature: item.id,
          tree: data.tree,
          // Folders start closed: the pane shows the skill's own files plus what
          // sits directly in each sibling folder, nothing deeper until asked.
          collapsedByDefault: true,
          file: { path: 'SKILL.md', kind: 'markdown', text: data.markdown || '', bytes: (data.markdown || '').length },
          summary: data.summary || {},
          onLoadFile: (rel) => get('/tree?id=' + encodeURIComponent(item.id) + '&path=' + encodeURIComponent(rel)),
          onExpand: data.tree && data.tree.expandable ? (rel) => post('/tree/expand', { id: item.id, rel }) : undefined,
        }),
        h(
          'div',
          { className: 'msh-foot' },
          h('span', { className: 'msh-small', style: { marginRight: 'auto', maxWidth: '58ch' } }, copied),
          // 详情只读：安装/移除等操作都在卡片或行的操作区完成，这里只留复制与关闭。
          h(Btn, { kind: 'ghost', onClick: () => copy(data.markdown || '') }, t('copyJson')),
          h(Btn, { onClick: props.onClose }, t('close')),
        ),
      )
    }

    function MarketDetailPanel(props) {
      const t = props.t
      const data = props.detail.data
      const row = props.detail.item
      return h(
        Modal,
        { size: 'panel', title: [h('span', null, t('marketPreviewTitle') + ' · ' + (data.item.title || data.item.name)), row.installed ? h(Tag, { key: 'in', on: true }, t('flagInstalled')) : null], onClose: props.onClose, closeLabel: t('close') },
        h(SplitDetail, {
          t,
          signature: data.marketId,
          tree: { root: data.marketId, rootLabel: data.item.source, nodes: data.files, expandable: false },
          file: data.content,
          summary: { ...data.item, project: data.item.source, formatLabel: data.item.sourceKind, bytes: row.bytes, version: data.item.version, description: data.item.description },
          onLoadFile: (rel) => get('/market/preview?id=' + encodeURIComponent(data.marketId) + '&path=' + encodeURIComponent(rel)),
        }),
        h(
          'div',
          { className: 'msh-foot' },
          h(Btn, { kind: 'primary', onClick: () => props.onInstall(row) }, t('install')),
          h(Btn, { onClick: props.onClose }, t('close')),
        ),
      )
    }

    function SkillForm(props) {
      const { t } = props
      const [targetId, setTargetId] = useState('')
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [whenToUse, setWhenToUse] = useState('')
      const [body, setBody] = useState('')
      const [overwrite, setOverwrite] = useState(false)
      const [touched, setTouched] = useState(false)

      const errors = {}
      const trimmedName = String(name || '').trim()
      if (!trimmedName) errors.name = t('errNameRequired')
      else if (/[\\/:*?"<>|]/.test(trimmedName) || trimmedName.startsWith('.')) errors.name = t('errNameChars')
      if (!String(description || '').trim()) errors.description = t('errDescriptionRequired')
      if (!targetId) errors.targetId = t('errTarget')
      const ok = Object.keys(errors).length === 0
      const chosen = (props.targets || []).find((target) => target.id === targetId)

      return h(
        Modal,
        // 与「配置扫描路径」同一档：挂在外层设置弹框上，四周各 10% 等距。
        { size: 'panel', title: t('addSkill'), onClose: props.onClose, closeLabel: t('close') },
        h('div', { className: 'msh-hint' }, t('hintAddSkill')),
        h(
          'div',
          { className: 'msh-form' },
          h(
            Field,
            { label: t('target'), wide: true, hint: chosen ? chosen.path : undefined },
            h(TargetSelect, { targets: props.targets, value: targetId, onChange: setTargetId, placeholder: t('chooseTarget') }),
            touched && errors.targetId ? h('span', { className: 'msh-err' }, errors.targetId) : null,
          ),
          h(
            Field,
            { label: t('name') },
            h('input', { className: 'msh-input', value: name, onChange: (e) => setName(e.target.value), placeholder: 'my-skill' }),
            touched && errors.name ? h('span', { className: 'msh-err' }, errors.name) : null,
          ),
          h(
            Field,
            { label: t('description') },
            h('input', { className: 'msh-input', value: description, onChange: (e) => setDescription(e.target.value), placeholder: t('descriptionPlaceholder') }),
            touched && errors.description ? h('span', { className: 'msh-err' }, errors.description) : null,
          ),
          h(Field, { label: t('whenToUse'), wide: true, hint: t('whenToUseHint') }, h('input', { className: 'msh-input', value: whenToUse, onChange: (e) => setWhenToUse(e.target.value) })),
          h(
            Field,
            { label: t('body'), wide: true, hint: t('bodyHint') },
            h('textarea', {
              className: 'msh-textarea',
              style: { minHeight: 140 },
              value: body,
              onChange: (e) => setBody(e.target.value),
              placeholder: '# 什么时候用\n\n1. …\n2. …\n',
            }),
          ),
        ),
        h(
          'div',
          { className: 'msh-foot' },
          h('span', { className: 'msh-small', style: { marginRight: 'auto' } }, t('skillFilePreview')),
          h('label', { className: 'msh-check' }, h('input', { type: 'checkbox', checked: overwrite, onChange: (e) => setOverwrite(e.target.checked) }), t('overwrite')),
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(
            Btn,
            {
              kind: 'primary',
              disabled: props.busy || !ok,
              onClick: () => {
                setTouched(true)
                if (ok) props.onSubmit({ targetId, name: trimmedName, description, whenToUse, body, overwrite })
              },
            },
            t('submit'),
          ),
        ),
      )
    }

    function UploadForm(props) {
      const { t } = props
      const [tab, setTab] = useState('browser')
      const [targetId, setTargetId] = useState('')
      const [name, setName] = useState('')
      const [description, setDescription] = useState('')
      const [overwrite, setOverwrite] = useState(false)
      const [files, setFiles] = useState([])
      const [source, setSource] = useState('')
      const fileInput = useRef(null)
      const dirInput = useRef(null)
      const targets = props.skillTargets

      const take = (list) => setFiles(Array.from(list || []).slice(0, 120))

      const submitBrowser = async () => {
        const payload = []
        for (const file of files) {
          const rel = file.webkitRelativePath || file.name
          if (TEXTUAL.test(rel)) payload.push({ path: rel, content: await file.text() })
          else payload.push({ path: rel, encoding: 'base64', content: await fileToBase64(file) })
        }
        await props.onSubmit(t('upload'), () => post('/upload', { kind: 'skill', targetId, files: payload, name: name || undefined, description: description || undefined, overwrite }))
      }

      const submitPath = () =>
        props.onSubmit(t('uploadPath'), () => post('/skill/import', { targetId, source, name: name || undefined, description: description || undefined, overwrite }))

      return h(
        Modal,
        // 与「配置扫描路径」「手动添加技能」同一档：挂在外层设置弹框，四周各 10%。
        { size: 'panel', title: t('upload'), onClose: props.onClose, closeLabel: t('close') },
        h(
          'div',
          { className: 'msh-tabs' },
          h('button', { className: 'msh-tab' + (tab === 'browser' ? ' msh-tab-on' : ''), type: 'button', onClick: () => setTab('browser') }, t('uploadPickFiles') + ' / ' + t('uploadPickDir')),
          h('button', { className: 'msh-tab' + (tab === 'path' ? ' msh-tab-on' : ''), type: 'button', onClick: () => setTab('path') }, t('uploadPath')),
        ),
        h(
          'div',
          { className: 'msh-form' },
          h(Field, { label: t('target'), wide: true }, h(TargetSelect, { targets, value: targetId, onChange: setTargetId, placeholder: t('chooseTarget') })),
        ),
        tab === 'browser'
          ? h(
              'div',
              { className: 'msh-field' },
              h(
                'div',
                { className: 'msh-bar' },
                h(Btn, { onClick: () => fileInput.current && fileInput.current.click() }, t('uploadPickFiles')),
                h(Btn, { onClick: () => dirInput.current && dirInput.current.click() }, t('uploadPickDir')),
                h('span', { className: 'msh-small' }, t('selectedFiles') + ': ' + files.length + (files.length ? ' · ' + files.map((f) => f.webkitRelativePath || f.name).slice(0, 4).join(', ') : '')),
              ),
              h('input', { ref: fileInput, type: 'file', multiple: true, style: { display: 'none' }, onChange: (e) => take(e.target.files) }),
              h('input', { ref: dirInput, type: 'file', multiple: true, style: { display: 'none' }, onChange: (e) => take(e.target.files), webkitdirectory: '', directory: '' }),
            )
          : h('div', { className: 'msh-form' }, h(
              Field,
              { label: t('uploadPath'), wide: true, hint: t('uploadPathHint') },
              // 与「配置扫描路径」的路径框同一交互：右侧「📁 选择文件夹」直接取本机目录。
              h(
                'div',
                { className: 'msh-path-row' },
                h('input', { className: 'msh-input', value: source, onChange: (e) => setSource(e.target.value), placeholder: 'C:\\path\\to\\skill · ~/downloads/skill.zip' }),
                h(PickFolderBtn, { t, onPicked: (picked) => setSource(picked) }),
              ),
            )),
        h(
          'div',
          { className: 'msh-form' },
          h(Field, { label: t('name'), hint: t('skillNameHint') }, h('input', { className: 'msh-input', value: name, onChange: (e) => setName(e.target.value) })),
          h(Field, { label: t('description') }, h('input', { className: 'msh-input', value: description, onChange: (e) => setDescription(e.target.value) })),
        ),
        h(
          'div',
          { className: 'msh-foot' },
          h('label', { className: 'msh-check' }, h('input', { type: 'checkbox', checked: overwrite, onChange: (e) => setOverwrite(e.target.checked) }), t('overwrite')),
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(Btn, { kind: 'primary', disabled: props.busy || !targetId || (tab === 'browser' ? !files.length : !source), onClick: tab === 'browser' ? submitBrowser : submitPath }, t('submit')),
        ),
      )
    }

    function InstallPanel(props) {
      const { t } = props
      const [targetId, setTargetId] = useState('')
      const [name, setName] = useState(props.row.name)
      const [overwrite, setOverwrite] = useState(false)
      const chosen = (props.targets || []).find((target) => target.id === targetId)
      return h(
        Modal,
        { size: 'panel', title: t('install') + ' · ' + (props.row.title || props.row.name), onClose: props.onClose, closeLabel: t('close') },
        h('div', { className: 'msh-hint' }, t('marketInstallHint')),
        props.row.homepage ? h('div', { className: 'msh-mono', title: props.row.homepage }, props.row.homepage) : null,
        props.row.description ? h('div', { className: 'msh-confirm-text' }, props.row.description) : null,
        (props.targets || []).length
          ? h(
              'div',
              { className: 'msh-form' },
              h(
                Field,
                { label: t('target'), wide: true, hint: chosen ? chosen.path : undefined },
                h(TargetSelect, { targets: props.targets, value: targetId, onChange: setTargetId, placeholder: t('chooseTarget') }),
                !targetId ? h('span', { className: 'msh-err' }, t('errTarget')) : null,
              ),
              h(Field, { label: t('name') }, h('input', { className: 'msh-input', value: name, onChange: (e) => setName(e.target.value) })),
            )
          : h('div', { className: 'msh-note' }, t('noTargets')),
        h(
          'div',
          { className: 'msh-foot' },
          h('label', { className: 'msh-check' }, h('input', { type: 'checkbox', checked: overwrite, onChange: (e) => setOverwrite(e.target.checked) }), t('overwrite')),
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(Btn, { kind: 'primary', disabled: props.busy || !targetId, onClick: () => props.onSubmit({ id: props.row.marketId, targetId, name, overwrite }) }, t('install')),
        ),
      )
    }

    /** 「打开文件夹」小图标按钮：调宿主 /reveal（只允许扫描范围内的目录）。 */
    function OpenFolderBtn(props) {
      const [failed, setFailed] = useState('')
      const open = () => {
        setFailed('')
        post('/reveal', { path: props.path }).catch((error) => setFailed(String((error && error.message) || error)))
      }
      return h(
        'span',
        { className: 'msh-openfolder-wrap' },
        h(
          'button',
          { type: 'button', className: 'msh-openfolder', title: t0(props.t, 'openFolder'), 'aria-label': t0(props.t, 'openFolder'), onClick: open, disabled: !props.path },
          h(
            'svg',
            { viewBox: '0 0 16 16', width: 13, height: 13, 'aria-hidden': true },
            h('path', {
              d: 'M1.5 4.5a1.5 1.5 0 0 1 1.5-1.5h3l1.5 1.5H13A1.5 1.5 0 0 1 14.5 6v5A1.5 1.5 0 0 1 13 12.5H3A1.5 1.5 0 0 1 1.5 11v-6.5z',
              fill: 'none',
              stroke: 'currentColor',
              strokeWidth: 1.2,
              strokeLinejoin: 'round',
            }),
          ),
        ),
        failed ? h('span', { className: 'msh-err msh-openfolder-err' }, failed) : null,
      )
    }

    function t0(t, key) {
      return typeof t === 'function' ? t(key) : key
    }

    /**
     * 安装视图（面板内嵌，不再是浮层弹框）：点「安装到…/安装到 DSH」后整个
     * 列表区被本视图替换（与面板零重叠，面包屑返回）。布局按设计稿：
     * 顶部渐变横幅卡（头像+名称+徽标+副标题+「展开详情」），下方表单
     * （写入目标下拉 / 存放路径+打开文件夹 / 技能名称），底栏覆盖勾选 +
     * 取消 / 写入安装。
     */
    function InstallDialog(props) {
      const t = props.t
      const targets = props.targets || []
      const [targetId, setTargetId] = useState((targets.find((target) => target.scopeType === 'global') || targets[0] || {}).id || '')
      const [name, setName] = useState(props.item.name)
      const [overwrite, setOverwrite] = useState(props.initialOverwrite === true)
      const [descOpen, setDescOpen] = useState(false)
      const chosen = targets.find((target) => target.id === targetId)
      const destPath = chosen ? chosen.path + '/' + (name.trim() || props.item.name) : ''
      const item = props.item || {}
      const badges = []
      if (item.client) badges.push(h('span', { key: 'client', className: 'msh-install-tag' }, item.client))
      if (item.formatLabel) badges.push(h('span', { key: 'fmt', className: 'msh-install-tag' }, item.formatLabel.split(' · ')[0]))
      if (item.bytes) badges.push(h('span', { key: 'bytes', className: 'msh-install-tag' }, formatBytes(item.bytes)))
      return h(
        'div',
        { className: 'msh-installpage' },
        // 面包屑返回
        h(Crumb, { backLabel: t('groupBack'), onBack: props.onClose, avatar: avatarFor(item.name), title: t('installDialogTitle'), meta: item.name }),
        // 渐变横幅卡：头像 + 名称 + 徽标 + 副标题 + 展开详情
        h(
          'div',
          { className: 'msh-install-banner' },
          h(
            'div',
            { className: 'msh-install-banner-head' },
            h('span', { className: 'msh-install-avatar', 'aria-hidden': true }, avatarFor(item.name).letter),
            h(
              'div',
              { className: 'msh-install-banner-main' },
              h('div', { className: 'msh-install-card-name', title: item.name }, item.name),
              badges.length ? h('div', { className: 'msh-install-tags' }, badges) : null,
            ),
          ),
          h(
            'div',
            { className: 'msh-install-banner-foot' },
            h('div', { className: 'msh-hint' }, t('installSubtitle')),
            item.description
              ? h(
                  'button',
                  { type: 'button', className: 'msh-install-desc-toggle', onClick: () => setDescOpen((value) => !value) },
                  (descOpen ? t('installDescCollapse') : t('installDescExpand')) + ' ›',
                )
              : null,
          ),
          item.description && descOpen ? h('div', { className: 'msh-install-banner-desc' }, item.description) : null,
        ),
        // 表单
        h(
          'div',
          { className: 'msh-install-body' },
          targets.length
            ? [
                h(Field, { key: 't', label: t('target'), wide: true }, props.renderSelect(targetId, setTargetId)),
                h(
                  Field,
                  { key: 'p', label: t('installPathLabel'), wide: true },
                  h(
                    'div',
                    { className: 'msh-install-path-row' },
                    h('input', { className: 'msh-input msh-install-path-input', value: destPath, readOnly: true, disabled: true }),
                    h(OpenFolderBtn, { t, path: chosen ? chosen.path : '' }),
                  ),
                ),
                h(Field, { key: 'n', label: t('installNameLabel'), wide: true }, h('input', { className: 'msh-input', value: name, onChange: (event) => setName(event.target.value) })),
              ]
            : h('div', { key: 'e', className: 'msh-note' }, t('noTargets')),
        ),
        // 底栏：覆盖勾选 + 取消/写入安装
        h(
          'div',
          { className: 'msh-foot msh-foot-bar' },
          h('label', { className: 'msh-check' }, h('input', { type: 'checkbox', checked: overwrite, onChange: (event) => setOverwrite(event.target.checked) }), t('overwrite')),
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(Btn, { kind: 'primary', disabled: props.busy || !targetId, onClick: () => props.onSubmit({ id: item.id, targetId, name, overwrite }) }, t('installWrite')),
        ),
      )
    }

    function InstallDshPanel(props) {
      const { t } = props
      const targets = props.dshTargets || []
      return h(InstallDialog, {
        t,
        item: props.item,
        targets,
        titleKey: t('installDsh'),
        submitLabel: t('installDsh'),
        busy: props.busy,
        onClose: props.onClose,
        onSubmit: props.onSubmit,
        /** DSH 目标只有一个扁平清单：优先全局库，不分组（自定义下拉）。 */
        renderSelect: (value, onChange) =>
          h(TargetDropdown, {
            targets: targets.map((target) => ({ ...target, scopeLabel: 'DSH 技能库', label: (target.scopeType === 'global' ? 'DSH 用户库' : target.scopeLabel + ' · DSH 项目技能') })),
            value,
            onChange,
            placeholder: t('chooseTarget'),
          }),
      })
    }

    function InstallToPanel(props) {
      const { t } = props
      const targets = props.targets || []
      return h(InstallDialog, {
        t,
        item: props.item,
        targets,
        titleKey: t('installTo'),
        submitLabel: t('submit'),
        busy: props.busy,
        onClose: props.onClose,
        onSubmit: props.onSubmit,
        /** 全部可写技能库：按来源分组（自定义下拉）。 */
        renderSelect: (value, onChange) => h(TargetDropdown, { targets, value, onChange, placeholder: t('chooseTarget') }),
      })
    }

    function RemoveConfirm(props) {
      const t = props.t
      const item = props.item
      const path = item.dir
      const question = t('removeAskSkill', { name: item.name })
      const effect = props.hint || t('removeSkillEffect')
      return h(
        Modal,
        {
          size: 'panel-sm',
          title: props.label || t('removeConfirmTitle'),
          ariaLabel: (props.label || t('remove')) + ' ' + item.name,
          onClose: props.onClose,
          closeLabel: t('close'),
        },
        h(
          'div',
          { className: 'msh-confirm' },
          h('span', { className: 'msh-confirm-icon', 'aria-hidden': true }, '!'),
          h(
            'div',
            { className: 'msh-confirm-body' },
            h('div', { className: 'msh-confirm-title' }, question),
            h('div', { className: 'msh-confirm-text' }, effect),
            h('div', { className: 'msh-confirm-path', title: path }, path || ''),
            props.busy ? h('div', { className: 'msh-small' }, t('busy')) : null,
          ),
        ),
        h(
          'div',
          { className: 'msh-foot' },
          h(Btn, { onClick: props.onClose }, t('cancel')),
          h(Btn, { kind: 'danger', disabled: props.busy, onClick: props.onSubmit }, props.label || t('remove')),
        ),
      )
    }

    /**
     * History only. Removal now deletes for real, so there is nothing to restore or
     * purge here: the panel lists what was removed, from where, and when, and the
     * backups list stays visible for files this manager edited.
     */
    function TrashPanel(props) {
      const { t } = props
      const [data, setData] = useState(null)

      const load = useCallback(async () => {
        try {
          setData(await get('/trash'))
        } catch (caught) {
          setData({ trash: [], backups: [], error: String((caught && caught.message) || caught) })
        }
      }, [])

      useEffect(() => {
        load()
      }, [load])

      return h(
        Modal,
        { size: 'panel', title: t('trash'), onClose: props.onClose, closeLabel: t('close') },
        h('div', { className: 'msh-hint' }, t('trashHistoryOnly')),
        data && data.error ? h('div', { className: 'msh-note' }, data.error) : null,
        data && data.trash && data.trash.length
          ? h(
              'div',
              { className: 'msh-list-flat' },
              data.trash.map((row) =>
                h(
                  'div',
                  { key: row.id, className: 'msh-row' },
                  h('span', { className: 'msh-badge msh-badge-skill' }, 'SKILL'),
                  h(
                    'div',
                    { className: 'msh-name' },
                    h('span', { className: 'msh-name-main' }, row.name),
                    row.deleted ? h(Tag, { key: 'del', warn: true }, t('flagDeleted')) : null,
                  ),
                  h(
                    'div',
                    { className: 'msh-sub' },
                    h('div', { className: 'msh-sub-line' }, (row.scopeLabel || '') + ' · ' + formatTime(row.at) + (row.files ? ' · ' + row.files + ' ' + t('removeFilesCount') : '')),
                    h('div', { className: 'msh-mono', title: row.from }, row.from),
                  ),
                ),
              ),
            )
          : h('div', { className: 'msh-small' }, t('trashEmpty')),
        data && data.backups && data.backups.length
          ? h(
              'div',
              { className: 'msh-group' },
              h('div', { className: 'msh-section' }, t('backups')),
              h('div', { className: 'msh-list-flat' }, data.backups.slice(0, 20).map((row) => h('div', { key: row.path, className: 'msh-mono', title: row.path }, formatTime(row.at) + ' · ' + row.path))),
            )
          : null,
        h(
          'div',
          { className: 'msh-foot' },
          h('span', { className: 'msh-small', style: { marginRight: 'auto' } }, t('trashNotRestorable')),
          h(Btn, { onClick: load }, t('refresh')),
          h(Btn, { onClick: props.onClose }, t('close')),
        ),
      )
    }

    /**
     * One source, shown as a card.
     *
     * The card is the "whole picture" view: the path is the headline (it is what
     * the user is configuring), the entry count and scope sit under it, and the
     * actions are real: 停用/恢复 flips the scan flag, 删除 drops a custom source.
     * Nothing here is decorative — every region is either information or a control.
     */
    function ScanSourceCard(props) {
      const { source, t } = props
      const avatar = avatarFor(source.short || source.label || '?')
      const unit = t('groupSkills')
      const off = source.hidden === true
      return h(
        'div',
        { className: 'msh-src msh-srccard' + (off ? ' msh-src-off' : '') },
        h(
          'div',
          { className: 'msh-srccard-top' },
          h('span', { className: 'msh-avatar', style: { background: avatar.background }, 'aria-hidden': true }, avatar.letter),
          h(
            'div',
            { className: 'msh-srccard-body' },
            h(
              'div',
              { className: 'msh-srccard-head' },
              h('span', { className: 'msh-src-name', title: source.label }, source.short || source.label),
              h('span', { className: 'msh-badge msh-badge-skill' }, 'SKILL'),
              source.custom ? h(Tag, { key: 'c' }, t('groupCustom')) : h(Tag, { key: 'b' }, t('sourceFixed')),
              source.dsh ? h(Tag, { key: 'd', on: true }, t('groupDsh')) : null,
              source.readOnly ? h(Tag, { key: 'ro', warn: true }, t('groupReadOnly')) : null,
            ),
            h(
              'div',
              { className: 'msh-srccard-path' },
              h('span', { className: 'msh-srccard-key' }, t('sourceCardPath')),
              h('span', { className: 'msh-mono', title: source.path }, source.pathDisplay || source.path || ''),
            ),
            h(
              'div',
              { className: 'msh-srccard-facts' },
              h('span', null, h('b', null, String(source.count ?? 0)), ' ' + unit),
              h('span', { className: 'msh-dotsep' }, '·'),
              h('span', null, source.scopeLabel || ''),
              source.exists === false ? h('span', { className: 'msh-flag-warn' }, t('sourceStateMissing')) : null,
            ),
          ),
        ),
        h(
          'div',
          { className: 'msh-srccard-actions' },
          props.canToggle
            ? h(
                Btn,
                {
                  kind: 'ghost',
                  onClick: () => props.onToggle(source),
                  title: off ? t('sourceShow') : t('sourceHide'),
                },
                off ? t('sourceEnable') : t('sourceDisable'),
              )
            : null,
          props.canRemove
            ? h(Btn, { kind: 'danger', onClick: () => props.onRemove(source), title: t('sourceDeleteHint') }, t('sourceDelete'))
            : null,
        ),
      )
    }

    /** The same source as a dense row: everything readable at a glance, actions at the end. */
    function ScanSourceRow(props) {
      const { source, t } = props
      const unit = t('groupSkills')
      const off = source.hidden === true
      return h(
        'div',
        { className: 'msh-row msh-scanrow' + (off ? ' msh-row-off' : '') },
        h('span', { className: 'msh-badge msh-badge-skill' }, 'SKILL'),
        h(
          'div',
          { className: 'msh-name' },
          h(
            'span',
            { className: 'msh-name-main', title: source.label },
            source.short || source.label,
            source.custom ? h(Tag, { key: 'c' }, t('groupCustom')) : null,
            source.dsh ? h(Tag, { key: 'd', on: true }, t('groupDsh')) : null,
            source.readOnly ? h(Tag, { key: 'ro', warn: true }, t('groupReadOnly')) : null,
            source.exists === false ? h(Tag, { key: 'm', warn: true }, t('sourceStateMissing')) : null,
          ),
          h('div', { className: 'msh-mono', title: source.path }, source.pathDisplay || source.path || ''),
        ),
        h(
          'div',
          { className: 'msh-sub' },
          h('div', { className: 'msh-sub-line' }, String(source.count ?? 0) + ' ' + unit + ' · ' + (source.scopeLabel || '')),
          h('div', { className: 'msh-small' }, off ? t('sourceStateOff') : t('sourceStateOn')),
        ),
        h(
          'div',
          { className: 'msh-row-actions' },
          props.canToggle ? h(Btn, { kind: 'ghost', onClick: () => props.onToggle(source) }, off ? t('sourceEnable') : t('sourceDisable')) : null,
          props.canRemove ? h(Btn, { kind: 'danger', onClick: () => props.onRemove(source) }, t('sourceDelete')) : null,
        ),
      )
    }

    /**
     * The host's native chooser, in the order the host itself resolves it:
     * the Desktop preload bridge first, then the uiWorkspace service. Both
     * lookups are guarded — an unavailable service must not throw. PickFolderBtn
     * falls back to a directory input when neither answers.
     * The service name is assembled at runtime so the locale audit, which scans
     * translation-call sites, does not mistake a service name for a copy key.
     */
    function directoryPicker() {
      const desktop = typeof globalThis !== 'undefined' ? globalThis.__DSH_DIRECTORY_PICKER__ : undefined
      if (desktop && typeof desktop.pick === 'function') return () => desktop.pick()
      const context = clientContext
      if (!context) return null
      let service
      try {
        service = typeof context.get === 'function' ? context.get('ui' + 'Workspace') : undefined
      } catch {
        service = undefined
      }
      if (service && typeof service.pickDirectory === 'function') return () => service.pickDirectory()
      return null
    }

    /**
     * Fallback chooser: a directory <input> works on every Chromium surface,
     * including the Desktop window. The picked folder is any entry's absolute
     * path minus its own relative path, so one file names the whole folder.
     */
    function folderFromInput(files) {
      const toSlash = (value) => String(value).replace(/\\/g, '/')
      for (const file of Array.from(files || [])) {
        const absolute = typeof file.path === 'string' ? file.path : ''
        const relative = typeof file.webkitRelativePath === 'string' ? file.webkitRelativePath : ''
        if (!absolute || !relative) continue
        // Chromium keeps `path` native and `webkitRelativePath` slash-separated,
        // so compare on one spelling and cut on the original length.
        if (!toSlash(absolute).endsWith(toSlash(relative))) continue
        const folder = absolute.slice(0, absolute.length - relative.length)
        if (folder) return folder.replace(/[\\/]+$/, '')
      }
      return ''
    }

    /**
     * 「选择文件夹」：优先宿主原生选择器（桌面端系统对话框、浏览器端 Host
     * 选择器）；宿主没暴露服务时退回目录输入框。两条路都不通才不渲染按钮，
     * 避免出现点了没反应的控件。
     */
    function PickFolderBtn(props) {
      const [failed, setFailed] = useState('')
      const [busy, setBusy] = useState(false)
      const fileInput = useRef(null)
      const native = directoryPicker()
      const canUseDirectoryInput = typeof document !== 'undefined' && typeof document.createElement === 'function' && 'webkitdirectory' in document.createElement('input')
      const pick = async () => {
        setFailed('')
        setBusy(true)
        try {
          const picked = await native()
          if (picked) props.onPicked(picked)
        } catch (error) {
          setFailed(String((error && error.message) || error))
        } finally {
          setBusy(false)
        }
      }
      if (!native && !canUseDirectoryInput) return null
      return h(
        'span',
        { className: 'msh-openfolder-wrap' },
        h(
          Btn,
          {
            kind: 'ghost',
            disabled: busy,
            onClick: native ? pick : () => fileInput.current && fileInput.current.click(),
            title: t0(props.t, 'pickFolder'),
          },
          '📁 ' + t0(props.t, 'pickFolder'),
        ),
        native
          ? null
          : h('input', {
              ref: fileInput,
              type: 'file',
              webkitdirectory: '',
              multiple: true,
              style: { display: 'none' },
              'aria-hidden': true,
              tabIndex: -1,
              onChange: (event) => {
                const folder = folderFromInput(event.target.files)
                event.target.value = ''
                if (folder) props.onPicked(folder)
                else setFailed(t0(props.t, 'pickerUnavailable'))
              },
            }),
        failed ? h('span', { className: 'msh-err msh-openfolder-err' }, failed) : null,
      )
    }

    /**
     * 扫描路径管理（图 2 排版，panel 定界弹层 = 外层设置弹框四周各 10%）：
     * 上卡「添加自定义扫描来源」（本机路径 + 选择文件夹 + 分组显示名 +
     * 添加/重置），下卡「已扫描来源」（内置 + 自定义，卡片/列表双视图，
     * 停用/恢复/删除），底部固定说明。
     */
    function ScanPathsPanel(props) {
      const { t } = props
      const [data, setData] = useState(null)
      const [pathValue, setPathValue] = useState('')
      const [label, setLabel] = useState('')
      const [error, setError] = useState('')
      // Both views are first-class: cards for surveying, rows for scanning a long
      // list. The choice is remembered per user, exactly like the main list.
      const [view, setView] = useState(() => {
        try {
          return localStorage.getItem(SCAN_VIEW_KEY) === 'row' ? 'row' : 'card'
        } catch {
          return 'card'
        }
      })

      const load = useCallback(async () => {
        try {
          setData(await get('/sources'))
        } catch (caught) {
          setData({ sources: [], error: String((caught && caught.message) || caught) })
        }
      }, [])

      useEffect(() => {
        load()
      }, [load])

      const rememberView = (next) => {
        setView(next)
        try {
          localStorage.setItem(SCAN_VIEW_KEY, next)
        } catch {
          /* private mode: this session only */
        }
      }

      const add = () => {
        setError('')
        return props
          .run(t('sourceAddBtn'), () => post('/source/add', { path: pathValue, label, short: label }))
          .then(() => {
            setPathValue('')
            setLabel('')
            return load()
          })
          .catch(() => {})
      }

      const reset = () => {
        setPathValue('')
        setLabel('')
        setError('')
      }

      const toggle = (source) =>
        props
          .run(source.hidden ? t('sourceShow') : t('sourceHide'), () =>
            post('/source/hidden', { sourceId: source.sourceId, hidden: source.hidden !== true }),
          )
          .then(load)
          .catch(() => {})

      const remove = (source) =>
        props
          .run(t('sourceDelete'), () => post('/source/remove', { sourceId: source.sourceId }))
          .then(load)
          .catch(() => {})

      // 全局 DSH 技能库是安装/移除的落点，不能停用；其余来源（含项目级
      // DSH 目录）都可以直接从列表里停用。配置面板只展示实际纳入扫描的来源。
      const canSilence = (source) => !(source.dsh && source.scopeType === 'global')
      const list = (data && data.sources) || []
      const builtins = list.filter((source) => !source.custom)
      const custom = list.filter((source) => source.custom)
      const viewProps = { t, onToggle: toggle, onRemove: remove }
      const itemFor = (source) =>
        view === 'card'
          ? h(ScanSourceCard, { key: source.sourceId, source, canToggle: canSilence(source), canRemove: source.custom === true, ...viewProps })
          : h(ScanSourceRow, { key: source.sourceId, source, canToggle: canSilence(source), canRemove: source.custom === true, ...viewProps })
      return h(
        Modal,
        { size: 'panel', title: t('sourcesConfig'), onClose: props.onClose, closeLabel: t('close') },
        data && data.error ? h('div', { className: 'msh-note' }, data.error) : null,
        error ? h('div', { className: 'msh-note' }, error) : null,

        // ---- 上卡：添加自定义扫描来源（图 2 排版） -----------------------
        h(
          'div',
          { className: 'msh-scanpanel-card' },
          h(
            'div',
            { className: 'msh-scanpanel-head' },
            h('span', { className: 'msh-section' }, t('sourcesAddTitle')),
            h('span', { className: 'msh-hint' }, t('sourcesAddDefaultHint')),
          ),
          h(
            'div',
            { className: 'msh-scanpanel-form' },
            h(
              Field,
              { label: t('sourceAddPath'), wide: true },
              h(
                'div',
                { className: 'msh-path-row' },
                h('input', {
                  className: 'msh-input',
                  value: pathValue,
                  onChange: (event) => setPathValue(event.target.value),
                  placeholder: 'C:\\Users\\you\\skills',
                }),
                h(PickFolderBtn, { t, onPicked: (picked) => setPathValue(picked) }),
              ),
            ),
            h(Field, { label: t('sourceAddLabel'), wide: true }, h('input', { className: 'msh-input', value: label, onChange: (event) => setLabel(event.target.value), placeholder: t('sourceAddLabelPlaceholder') })),
            h(
              'div',
              { className: 'msh-scanpanel-actions' },
              h(Btn, { kind: 'primary', disabled: !pathValue.trim(), onClick: add }, '+ ' + t('sourceAddBtn')),
              h(Btn, { kind: 'ghost', onClick: reset, disabled: (!pathValue.trim() && !label.trim()) || props.busy }, t('sourceReset')),
            ),
          ),
          h('div', { className: 'msh-hint' }, t('sourcesAddHint')),
          h('div', { className: 'msh-hint' }, t('sourceNeverScanned')),
        ),

        // ---- 下卡：已扫描来源 -------------------------------------------
        h(
          'div',
          { className: 'msh-scanpanel-card' },
          h(
            'div',
            { className: 'msh-scanpanel-head' },
            h('span', { className: 'msh-section' }, t('sourcesSupport')),
            h(
              'div',
              { className: 'msh-scanpanel-head-right' },
              h('span', { className: 'msh-small' }, t('sourcesTotal', { n: String(list.length) })),
              h(
                'div',
                { className: 'msh-tabs', role: 'tablist', 'aria-label': t('scanViews') },
                ['card', 'row'].map((key) =>
                  h(
                    'button',
                    {
                      key,
                      type: 'button',
                      role: 'tab',
                      'aria-selected': String(view === key),
                      className: 'msh-tab' + (view === key ? ' msh-tab-on' : ''),
                      onClick: () => rememberView(key),
                    },
                    key === 'card' ? t('viewCard') : t('viewRow'),
                  ),
                ),
              ),
            ),
          ),
          builtins.length || custom.length
            ? [
                builtins.length ? h('div', { key: 'b', className: view === 'card' ? 'msh-sources' : 'msh-list' }, builtins.map(itemFor)) : null,
                custom.length
                  ? [h('div', { key: 'ch', className: 'msh-section', style: { marginTop: 10 } }, t('groupCustom')), h('div', { key: 'c', className: view === 'card' ? 'msh-sources' : 'msh-list' }, custom.map(itemFor))]
                  : null,
              ]
            : h('div', { className: 'msh-note' }, t('sourceEmptyList')),
        ),
        h('div', { className: 'msh-scanpanel-empty-hint' }, t('sourcesConfigFooter')),
      )
    }

    function SourcesPanel(props) {
      const { t } = props
      const [data, setData] = useState(null)
      const [kindOf, setKindOf] = useState('github-cdn')
      const [label, setLabel] = useState('')
      const [url, setUrl] = useState('')
      const [repo, setRepo] = useState('')
      const [ref, setRef] = useState('main')
      const [pathValue, setPathValue] = useState('')
      const [options, setOptions] = useState('')
      // 同步按源记录：全局 busy 只会把所有按钮一起变灰，看不出是哪一条在跑。
      const [syncing, setSyncing] = useState('')
      // 正在编辑的源 id；空表示表单处于「新增」状态。
      const [editing, setEditing] = useState('')

      const load = useCallback(async () => {
        try {
          setData(await get('/market/sources'))
        } catch (caught) {
          setData({ sources: [], kinds: [], error: String((caught && caught.message) || caught) })
        }
      }, [])

      useEffect(() => {
        load()
      }, [load])

      const resetForm = () => {
        setEditing('')
        setKindOf('github-cdn')
        setLabel('')
        setUrl('')
        setRepo('')
        setRef('main')
        setPathValue('')
        setOptions('')
      }

      const startEdit = (source) => {
        setEditing(source.id)
        setKindOf(source.kind)
        setLabel(source.label || '')
        setUrl(source.url || '')
        setRepo(source.repo || '')
        setRef(source.ref || 'main')
        setPathValue(source.path || '')
        setOptions(source.options && Object.keys(source.options).length ? JSON.stringify(source.options) : '')
      }

      const submit = () => {
        let parsed = {}
        if (options.trim()) {
          try {
            parsed = JSON.parse(options)
          } catch {
            parsed = null
          }
          if (parsed === null) {
            return props.run(t('marketSourceAdd'), async () => {
              throw new Error('选项 JSON 解析失败')
            }).catch(() => {})
          }
        }
        const body = { kind: kindOf, label, url, repo, ref, path: pathValue, options: parsed }
        const updating = !!editing
        if (updating) body.id = editing
        return props
          .run(updating ? t('marketSourceSave') : t('marketSourceAdd'), () =>
            post(updating ? '/market/source/update' : '/market/source/add', body),
          )
          .then(() => {
            resetForm()
            return load()
          })
          .then(props.onSynced)
          .catch(() => {})
      }

      const sync = (source) => {
        setSyncing(source.id)
        return props
          .run(t('marketSync'), () => post('/market/sync', { id: source.id }))
          .then(() => load())
          .then(props.onSynced)
          .catch(() => {})
          .finally(() => setSyncing(''))
      }

      return h(
        Modal,
        { size: 'panel', title: t('sources'), onClose: props.onClose, closeLabel: t('close') },
        h('div', { className: 'msh-hint' }, t('marketIntro')),
        data && data.error ? h('div', { className: 'msh-note' }, data.error) : null,
        data && data.dir ? h('div', { className: 'msh-small' }, data.dir) : null,
        data && data.sources
          ? h(
              'div',
              { className: 'msh-list-flat' },
              data.sources.map((source) =>
                h(
                  'div',
                  { key: source.id, className: 'msh-row' },
                  h('span', { className: 'msh-badge' }, source.kind),
                  h(
                    'div',
                    { className: 'msh-name' },
                    h('span', { className: 'msh-name-main', title: source.label }, source.label),
                    source.enabled ? null : h(Tag, { key: 'off' }, t('marketSourceDisable')),
                    source.builtin ? h(Tag, { key: 'b' }, '内置') : null,
                    source.fromConfig ? h(Tag, { key: 'c' }, '配置行') : null,
                  ),
                  h(
                    'div',
                    { className: 'msh-sub' },
                    h('div', { className: 'msh-sub-line' }, t('marketSourceState') + '：' + (source.status === 'never' ? t('marketStatusNever') : source.status === 'error' ? t('marketStatusError') : t('marketStatusOk')) + (source.counts && source.counts.skills ? ' · ' + source.counts.skills + ' skills' : '') + (source.lastSyncAt ? ' · ' + formatTime(source.lastSyncAt) : '')),
                    h('div', { className: 'msh-mono', title: source.url || source.repo || source.path }, source.url || source.repo || source.path || source.id),
                  ),
                  h(
                    'div',
                    { className: 'msh-row-actions' },
                    h(
                      Btn,
                      {
                        kind: 'ghost',
                        // 同步按条显示 loading：只有正在跑的那条变「同步中…」，
                        // 其余条目禁用但不伪装成忙碌。
                        disabled: props.busy || (!!syncing && syncing !== source.id),
                        onClick: () => sync(source),
                      },
                      syncing === source.id ? t('marketSyncBusy') : t('marketSync'),
                    ),
                    // 配置行提供的源在页面上改了也会被配置盖回，所以这里不给编辑。
                    h(Btn, {
                      kind: 'ghost',
                      disabled: source.fromConfig === true,
                      title: source.fromConfig ? t('marketSourceConfigLocked') : t('marketSourceEdit'),
                      onClick: () => startEdit(source),
                    }, t('marketSourceEdit')),
                    h(Btn, { kind: 'ghost', onClick: () => props.run(source.enabled ? t('marketSourceDisable') : t('marketSourceEnable'), () => post('/market/source/enabled', { id: source.id, enabled: !source.enabled })).then(load).catch(() => {}) }, source.enabled ? t('marketSourceDisable') : t('marketSourceEnable')),
                    h(Btn, { kind: 'danger', onClick: () => props.run(t('marketSourceRemove'), () => post('/market/source/remove', { id: source.id })).then(load).then(props.onSynced).catch(() => {}) }, t('marketSourceRemove')),
                  ),
                ),
              ),
            )
          : null,
        h(
          'div',
          { className: 'msh-section', style: { marginTop: 6 } },
          editing ? t('marketSourceEditTitle') : t('marketSourceAdd'),
        ),
        editing ? h('div', { className: 'msh-hint' }, t('marketSourceEdit') + '：' + editing) : null,
        h(
          'div',
          { className: 'msh-form' },
          h(
            Field,
            { label: t('marketSourceKind') },
            h(
              'select',
              { className: 'msh-select', value: kindOf, onChange: (e) => setKindOf(e.target.value) },
              (data && data.kinds ? data.kinds : ['github-cdn', 'git', 'dir', 'http']).map((key) => h('option', { key, value: key }, key)),
            ),
          ),
          h(Field, { label: t('marketSourceLabel') }, h('input', { className: 'msh-input', value: label, onChange: (e) => setLabel(e.target.value) })),
          kindOf === 'github-cdn' || kindOf === 'git'
            ? h(Field, { label: t('marketSourceRepo'), hint: 'owner/name' }, h('input', { className: 'msh-input', value: repo, onChange: (e) => setRepo(e.target.value), placeholder: 'anthropics/skills' }))
            : null,
          kindOf === 'github-cdn' || kindOf === 'git'
            ? h(Field, { label: t('marketSourceRef') }, h('input', { className: 'msh-input', value: ref, onChange: (e) => setRef(e.target.value) }))
            : null,
          kindOf === 'git' || kindOf === 'http'
            ? h(Field, { label: t('marketSourceUrl'), wide: true }, h('input', { className: 'msh-input', value: url, onChange: (e) => setUrl(e.target.value), placeholder: kindOf === 'http' ? 'https://example.com/market.json' : 'https://github.com/owner/repo.git' }))
            : null,
          // 本机目录与市场源同为本地路径，同样给出「📁 选择文件夹」。
          kindOf === 'dir'
            ? h(
                Field,
                { label: t('marketSourcePath'), wide: true },
                h(
                  'div',
                  { className: 'msh-path-row' },
                  h('input', { className: 'msh-input', value: pathValue, onChange: (e) => setPathValue(e.target.value), placeholder: 'D:\\skills-market' }),
                  h(PickFolderBtn, { t, onPicked: (picked) => setPathValue(picked) }),
                ),
              )
            : null,
          h(Field, { label: t('marketSourceOptions'), wide: true }, h('input', { className: 'msh-input', value: options, onChange: (e) => setOptions(e.target.value), placeholder: '{"prefix":"skills/","maxSkills":60,"limit":300}' })),
        ),
        h(
          'div',
          { className: 'msh-foot' },
          editing ? h(Btn, { kind: 'ghost', style: { marginRight: 'auto' }, onClick: resetForm }, t('marketSourceCancelEdit')) : null,
          h(Btn, { onClick: props.onClose }, t('close')),
          h(Btn, { kind: 'primary', disabled: props.busy, onClick: submit }, editing ? t('marketSourceSave') : t('marketSourceAddBtn')),
        ),
      )
    }

    /** Client context captured in apply: components read host services through it. */
    let clientContext = null

    const moduleExports = {
      inject: ['slots', 'locale'],
      apply(ctx) {
        clientContext = ctx
        // Unload or HMR replacement must not leave a dead context behind: the
        // folder chooser would otherwise call a disposed service.
        ctx.effect(() => () => {
          if (clientContext === ctx) clientContext = null
        })
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }))
        // `ctx.locale.bind` resolves a key but does not expand `{name}` itself.
        const bound = typeof ctx.locale.bind === 'function' ? ctx.locale.bind(NS) : null
        const translate = (key, vars) => {
          let text = bound ? bound(key) : typeof ZH[key] === 'string' ? ZH[key] : key
          if (typeof text !== 'string') text = key
          if (vars && typeof text === 'string') {
            for (const entry of Object.entries(vars)) text = text.split('{' + entry[0] + '}').join(String(entry[1]))
          }
          return text
        }
        ctx.effect(
          () =>
            ctx.slots.inject('settings.section', () =>
              ctx.slots.register(
                {
                  name: 'settings.section',
                  id: CLIENT_ID,
                  order: 92,
                  locale: NS,
                  label: () => translate('sectionTitle'),
                  inject: () => ({}),
                },
                function HubSlot() {
                  return h(HubPage, { t: translate })
                },
              ),
            ),
          'mcp-skill-hub: settings section',
        )
      },
    }

    // Pure view helpers, attached to the module for the contract test only; the
    // loader reads `inject` and `apply` and ignores everything else.
    moduleExports.apply.moduleInternals = {
      buildTree,
      flattenTree,
      inlineNodes,
      formatBytes,
      avatarFor,
      settingsDialogFor,
      folderFromInput,
      groupItemsBySource,
      HubPage,
      Modal,
      RemoveConfirm,
      ScanPathsPanel,
      SourcesPanel,
      ScanSourceCard,
      ScanSourceRow,
      ItemCard,
      ItemRow,
      ActionButtons,
      SplitDetail,
      FileTree,
      DetailPanel,
      McpPage,
      McpCard,
      McpServerForm,
      McpImportPanel,
      McpRemoveConfirm,
      McpDisableConfirm,
      McpToolsPanel,
    }

    return moduleExports
  },
})
