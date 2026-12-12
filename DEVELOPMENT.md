# 开发调试

## 1.4.1 开发基线

应用代码和界面资源来自 `EasyLauncher-1.4.1-x64.zip`。它的 `resources/app.asar` 与本机安装版逐字节一致。仓库的 npm 构建配置、开发脚本、测试和 `native/` 源码沿用 1.3.0 源码包。1.4.1 发布包提供了原生组件的编译产物，本机开发和测试打包使用这些产物。

首次设置时，从 1.4.1 发布包把 `resources/flash/` 和 `resources/native/` 放到开发目录下同名位置。这两类运行依赖由 Git 忽略。本机已完成设置。

```powershell
npm ci
npm run dev:keep
```

打包 Windows 测试版时，使用下面的命令保留 1.4.1 发布包的原生组件。产物在 `dist/win-unpacked/`，可单独启动并使用该目录下自己的 `data/`。

```powershell
npm exec --offline -- electron-builder --win --dir --publish never --config.electronDist=node_modules/electron/dist
```

`npm run build` 会重新编译仓库中的 1.3.0 原生源码。恢复验证已通过 JavaScript 语法检查、隔离开发启动和 Windows 测试打包。原始 1.3.0 上的 231 项测试全部通过。在 1.4.1 恢复版上有 226 项通过，5 项旧测试失败，涉及降临奖励刷新、竞技场日常队列、显示桥字节码以及商店和药水事件监听。开始修改这些功能前，可以用这组结果做对照。

## 日常开发

不在每次改动后打包。直接从源码运行，完成验证后再发布。

本轮前后台优化在开发版启用：当前前台 Flash 温和提权、后台网页节流、切换/失焦恢复。`npm run dev:keep -- --perf` 保留登录并记录 CPU、内存、优先级和实际 GPU 后端。默认保留原有 Flash 呈现方式；仅做 direct 对照时追加 `--flash-direct`，不带此参数重新启动即恢复。系统电源计划保持不变。详见 PERFORMANCE.md。

```powershell
npm run dev
```

`npm start` 同样启动开发模式。每次启动前重置 **.dev-session/data**，包含开发账号、Cookie、缓存、设置、日志及 Flash 运行数据；不会删除根目录 data、dist 下任何数据，也不会处理其他启动器的账号。

窗口标题和首页会显示“开发模式”。要测试下一轮修改，先从开发版托盘退出，再运行上述命令。仅关闭首页不会退出托盘进程；检测到开发会话仍在运行时会拒绝清理，不会边运行边删除数据。

需要暂时保留开发登录状态时：

```powershell
npm run dev:keep
```

默认清理只针对独立目录，并验证最终真实路径，拒绝链接/junction 指向别处。active.json 只记录开发运行器与子进程 PID，避免误删正在运行的开发会话。

运行检查：npm run check、npm test。开发模式实际启动记录保存在 .cache/verification/development-session.json。

变速组件源码位于 native/，修改后执行 `npm run build:native`。需要 MinGW-w64 x64 GCC；本机默认 D:/Dev/mingw64/bin/gcc.exe，其他机器通过 EASYLAUNCHER_CC 指定。构建输出 easy-clockctl.exe、easy-clock.dll 和 MinHook-LICENSE.txt 到 resources/native。`npm run build` 会先重建这些组件。构建完成后必须退出并重启开发版，已有进程不会热替换 DLL；用 `npm run dev:keep` 保留登录数据。

变速验证：`npm run test:native-speed` 检查四类时钟、0.5～20 倍、进程隔离、切换连续性和 Sleep 保持原速；`npm run test:flash` 验证真实 Flash 34，追加 `-- --flash32` 验证 Flash 32。这些测试使用独立本地进程与 SWF，不登录游戏，也不向其他启动器写倍率。真实游戏流畅度仍需用户实测。

标签独立变速验证：`npm run test:speed-mode`（另一内核追加 `-- --flash32`），通过实际设置下拉、倍率菜单和快捷键 IPC，在本地 AS3 Flash 中验证多标签、多窗口、iframe、刷新后倍率恢复、模式切换还原及设置持久化。结果保存在 .cache/verification/speed-mode-*.json。既有游戏进程不会热更新主进程代码；退出开发版后用 `npm run dev:keep` 重新打开即可保留登录。

当前隐藏实现是独立 Flash 显示桥，旧图像匹配、模板和模拟点击代码及其测试已删除。20 项测试中 19 项通过、1 项因当前沙箱不能创建链接而跳过；两份内置 Flash 的真实本地集成验证通过。用户在真实主城已确认人物自动隐藏，工具栏晚加载修正后再次确认首次进入小眼睛会自动带斜杠。

修改 src/flash/EasyPlayerVisibility.as 后执行 npm run build:visibility，随后运行 npm run test:player-visibility（另一内核追加 -- --flash32）。编译需要 JDK 和 JPEXS FFDec，设置 FFDEC_HOME 指向其目录；默认可使用本项目 .cache 下已有工具。预编译 ABC 已随源码提供，日常 npm run dev 不依赖 Java。游戏资源未知版本时只记录未适配，不能强行跳过 SHA 校验。

区服卡片保存进服地址和凭证。用 npm run dev:keep 保留测试数据，用 npm run test:account-login 验证凭证恢复和到期回退。参见 ACCOUNTS.md。

时装筛选：`src/flash/EasyFashionFilters.as` 标签和加成统一复用原生 ComboBox_1，在时装合成/强化/幻化页面初始化时创建，按标签、属性和原名称搜索取交集。`scripts/PatchFashionFilters.java` 仅在原模块的 initUI、refresh、destory 插入九处调用，保留原排序、分页及操作；资源由 `src/main/fashion-filters-swf.js` 校验后按需适配，未知资源保持原样。日常开发使用已提供的 SWF，无需 Java。

修改后执行 `npm run build:fashion-filters -- <官方TabardPlugin.swf路径>`（JDK、FFDEC_HOME），构建来源的摘要保存在 `src/flash/fashion-filters.json`。独立验证：先 `node scripts/build-fashion-probe.js`，再 `npm run test:fashion-filters`；Flash 32 追加 `-- --flash32`。验证覆盖实际字节码调用、原生标签点击事件约定、组合条件、空列表、重置和页面销毁；测试控件为独立模拟，真实原生皮肤布局需游戏中确认。

显示协助等级：`src/flash/EasyAssistLevels.as` 在 NinjaAidPlugin 的 NinjaListRender.data 末尾更新两个不接收鼠标事件的文本。等级读取 propInfo.lvl；节点进度与原游戏进度条一致，统计 propInfo.nodeList 中 lightenFlag 为真的节点数，不读取特长等级。未解锁卡片不显示。列表初始化、升级回包、切换筛选及卡片复用均走原 data 刷新，未点击卡片的列表摘要可能没有 nodeList；仅对舞台上可见且缺明细的卡片，通过官方 QueryNinjaAidCommand 串行补查，间隔 100ms，不选择或使用忍者。查询结果按数据对象弱引用缓存；移出舞台取消待发任务，过时回包不写入新卡片，失败或 8 秒超时不自动重试，没有定时轮询。assistLevels 默认开启，修改开关后已加载的游戏需刷新。

构建：`npm run build:assist-levels -- <官方NinjaAidPlugin.swf路径>`（JDK、FFDEC_HOME），资源摘要保存在 `src/flash/assist-levels.json`；未知模块保持原样。验证：`node scripts/build-assist-probe.js` 后 `npm run test:assist-levels`，Flash 32 追加 `-- --flash32`。独立测试覆盖实际字节码调用、满级、升级进度归零、未解锁卡片、卡片复用、未点击卡片补查、过时任务跳过和移出舞台取消；真实游戏排版仍需实测。

自动寻找封印忍者：游戏窗口“更多”菜单按当前标签页手动开始/停止，不设全局自动开关。`src/main/sealed-ninja.js` 使用主进程墙钟每秒检查已启动任务；未启动或完成后没有检查定时器。正常相邻地图寻路、到达后官方 NPC 刷新、接近目标、发起原生 PVE 挑战依次执行，拒绝未完成刷新就判空。通过 EasySealedNinja 的 BattleKeyDef.END 计数，只计当前已发起的目标，重复结算不重复累计；完成两场（不论胜负）或巡查完指定地图即停止。失败/超时路线跳过，查询失败停止，战斗失败不会计作完成。固定顺序：木叶训练场、死亡森林、死亡森林深处、短册街、终末谷下方、回木叶村（不查）、五封结界、热沙荒野、风之国沙漠。完整目的地交给 CrossSceneGotoNpcCommand 寻路，途经地图不查询、不枚举目标、不战斗；只有到达指定地图且完成 NPC 刷新才检查。回村调用 HUD 木叶标志的 RequestGohomeCommand，不调用消耗道具的场景瞬移接口；回村失败停止，不替换为普通寻路或道具传送。组队需为队长；实际战斗沿用游戏内战斗设置。开始/停止只属于指定 guest，网页刷新/销毁取消任务，重启不自动恢复。

修改桥后使用 build:visibility 编译（FFDEC_HOME），预编译 sealed-ninja.abc 随源码提供。`node scripts/build-sealed-probe.js` 后 `npm run test:sealed-ninja`，Flash32 追加 `-- --flash32`。测试为独立模拟环境，覆盖原生命令形状、地图范围、目标、两场结束事件和停止；真实地图通行条件与寻路仍需游戏实测。Node 状态机测试在 tests/sealed-ninja.test.js。

封印忍者战斗接续：只在任务 token 和本次目标匹配、BattleInfo.type 为普通 NPC 且非观战时，利用已有状态检查触发维护。原生战斗进入 FIGHTING 后，未开自动则调用 RequestAutoFightCommand，未开游戏内二倍速则调用 SendSpeedMessageCommand(1)，每场至多请求一次，沿用原生等级/模式限制，不触及启动器倍率。结算只识别 FightWinUI/FightLoseUI 并等待可见且已绑定 CLICK 处理器的确认按钮，通过其原生点击处理退出；FightOverView.numChildren 固定为0，必须用公开 view/ui getter 遍历。BattleKeyDef.END 在确认销毁后计数，第二场也先确认再由主进程停任务。手动停止移除任务监听并禁止后续维护。独立 Flash32/34 测试覆盖真实封装形状（numChildren=0）、按钮未就绪、胜/负确认、已开启不切换和停止隔离。

自动日常页面：更多菜单的“自动日常”打开 `src/renderer/daily-panel.js` 独立面板，目前承载封印忍者项目，展示路线、0/2 完成进度、运行摘要、开始/停止和错误。打开时绑定当前 guestId，状态刷新不会跟随其他标签；所有任务操作仍通过主进程校验的 sealed-ninja IPC。页面仅在可见时每秒读取主进程内存状态，关闭释放刷新计时器，不停止后台任务；打开不会自动开始。异步结果通过关闭标记和 revision 防止覆盖后续操作。检验：`npm run test:daily-panel` 用隔离 Electron 页面验证手动启动、标签绑定、运行进度、关闭不停止、停止与 Escape；不操作实际角色。
