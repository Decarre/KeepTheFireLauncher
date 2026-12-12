# 当前开发版：独立 Flash 时钟组件

当前开发版已替换旧 speedctl.exe / speedhook.dll。新组件源码及构建说明见 native/README.md：只对 Flash PPAPI 注入，按启动器 PID + 插件 PID 建立独立命名管道，四类计时器共用 QPC 虚拟时间轴，不修改 Sleep，也不对网页渲染进程变速。现有全局倍率与空格切换界面保留。

这次替换不调整 Windows 安全配置；插件运行仍沿用现有 no-sandbox 兼容参数。1x 从未启用过时不注入；已启用后还原 1x 保留计时连续性，不卸载 DLL。已发布 v0.1.6 的包不会因源码修改自动更新。

下面为旧实现的历史调查记录，不代表当前开发版组件。

# 历史：三版发布包对比与 0.1.2 修复

## 本次结论

0.1.1 在真实 Flash 插件中加速无效的原因已复现：重构时移除了原版的 no-sandbox 应用启动参数。webview 的 sandbox:false 仅作用于对应页面进程，没有关闭另一个 PPAPI Flash 插件进程的沙箱。speedhook.dll 能加载到网页渲染进程，加载到实际运行 Flash 的 Pepper Plugin 时则返回 LoadLibraryW returned NULL in target process。之前以普通网页 performance.now() 为依据的验证不足以证明 Flash 游戏加速。

0.1.2 恢复原项目的 no-sandbox 兼容启动参数。仅增加这一项就使本地 Flash 动画中的 getTimer() 达到目标倍率，不需要增加 RendererCodeIntegrity 等其他参数。此参数关闭本应用 Chromium 沙箱；没有关闭或改写 Windows 内存完整性。界面仍禁用 Node 集成，IPC 仍限制受信本地窗口，但不将这些措施等同于完整浏览器沙箱。

## 已解包对比的对象

分别下载 2.0.0、2.1.0、2.2.0 的正式安装包，静态解出 resources/app.asar、resources/native、resources/flash 和主 EXE，没有启动原作者程序。包内 JavaScript 可直接读取，因此不必只依赖 GitHub 源码 ZIP。原始文件和逐行差异保存于 .cache/upstream-review。

|项目|2.0|2.1|2.2|
|---|---|---|---|
|speedctl.exe / speedhook.dll|相同二进制|与 2.0 SHA-256 相同|与 2.0 SHA-256 相同|
|两份 Flash DLL|相同二进制|与 2.0 SHA-256 相同|与 2.0 SHA-256 相同|
|主 EXE 的 .text 代码段|与本项目 Electron 11.5.0 相同|相同|相同|
|no-sandbox 等兼容启动参数|存在|存在|存在|
|游戏页面定向 PID 注入|按通用进程类型扫描为主|注册游戏 WebContents，DOM 就绪及切倍率时定向注入|与 2.1 的对应函数逐字相同|
|补扫流程|5 秒冷却及 Win11 二次扫描|去掉冷却，3/8/15 秒补扫，清理退出 PID|与 2.1 相同|
|内存完整性提示|读注册表后提示关闭，将部分失败归因于 HVCI|删除该检测、提示和错误归因|沿用 2.1|
|其他变化|多区凭证、画质与标签交互|按 QQ+区服保存、DPAPI、性能档位、缩放、凭证处理等|新增 video-cache.js、debug-console.js，继续修改账号/UI 等|

重要区别：no-sandbox 不是 2.1 才新增的。它在 2.0 就有；本项目首轮重构删掉了它。2.1 的加速更新是在保留这个既有运行环境的基础上调整调度。只移植调度，遗漏此前已有的插件运行条件，仍然不能让 Flash 加速。

2.1 与 2.2 的 injectSpeedHook、updateNativeRate、setSpeedRate、getAllRelevantChildPids、pruneInjectedPids、trackGameContents、injectIntoGameContents、injectAllChildProcesses、scheduleSpeedRescan 对应函数一致。

二进制 SHA-256：

- speedctl.exe：8d1c7f0373d35b39f5ed54f19c9a36c3363fe4e0314673fbee946be8d64e0a64
- speedhook.dll：a2638001741b563214af97b19a4ac3dc6f2c08545ec32333ad79fa0e0efd0725
- Flash 32：dfe88de3e227d2d703a3aea220b729969256b823b7cda89b139e7f851d7dbf02
- Flash 34：cb91e4589f0a854dd0f23a21d6feee623a857a1dee112b8cb5e5a7c9be0af6f2

## 真正 Flash 进程的正反对照

生成本地 SWF 动画，在 PPAPI Flash 中循环调用 getTimer()，通过插件脚本接口读取数值，并与未注入的主进程墙钟比较。使用生产 configureRuntime 和 SpeedControl，无游戏登录或远程页面。

|配置|2 倍时实测|4 倍时实测|结果|
|---|---:|---:|---|
|复现 0.1.1：过滤 no-sandbox|0.986|0.992|倍率无效；Pepper Plugin 沙箱开启；DLL 加载失败|
|0.1.2：Flash 34|2.000|3.995|通过；恢复 1 倍约 0.994|
|0.1.2：Flash 32|2.003|3.968|通过；恢复 1 倍约 1.046|

本机 Windows DeviceGuard 显示 VBS 状态 2，SecurityServicesRunning 含 2，内存完整性正在运行。测试没有修改这些配置。

复现命令：npm run test:flash；检查 Flash 32：npm run test:flash -- --flash32。负对照：npm run test:flash -- --sandbox-baseline，预期退出码 1。机器可读结果位于 .cache/verification/flash-speed-*.json。11 项核心与调度测试通过。

仍需区分：本次已经验证真正的 Flash 插件内计时，且复现并排除了先前的失败原因；并没有用实际账号进入火影区服、验证战斗动画或服务器行为，也不保证其他电脑/杀毒策略下全部兼容。在线服务器控制的行为不会因为客户端计时变快而获得相同比例加速。

## 界面端到端验证

使用实际 main.js、游戏页面的 speed-select 下拉框及正式 IPC 处理器，将游戏导航重定向至本地 Flash 测试页；未调用 SpeedControl 测试替身。依次选择 1/2/4/1 倍，Flash 内实测 0.992/1.982/3.985/0.996 倍，通过。机器可读结果：.cache/verification/flash-speed-ui-e2e.json。
