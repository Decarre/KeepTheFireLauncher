# 非图像隐藏：实现与验证

## 已确认的事实

用户提供的 D:\Game\HYOL-Assistant-NB2 使用 Electron 11 系列。resources/app 下 JavaScript 明文可读，resources/mods/swf 含 entry.mod.swf 等客户端补丁。仅作静态读取和反编译分析，没有运行该启动器或读取账号配置。

swf-bridge.js 的 call 方法先调用 Flash 注册的 hyolReady，检查桥版本，再调用 hyolExec(op, ...)。主进程 applyHidePlayers 调用 hideplayers 操作；补丁 ActionScript 等到 PlayerModel.selfPlayer 存在，才调用 SetOtherPlayersBodyVisibleCommand(false)。一键觉醒等是该桥的其他业务操作，不是本次实现范围。

因此其“内存桥”的关键路径实际是：客户端 SWF 补丁 -> Flash ExternalInterface -> 页面 JavaScript -> Electron。不是根据截图找按钮，也不需要扫描 Windows 内存才实现隐藏。

样本的资源加载由本地代理完成，替换前检查原 SWF 的 SHA-256；不匹配就不替换。EasyLauncher 没有复制该软件的 JavaScript 或补丁 SWF，没有使用其证书/代理方案。2026-11-10 重新下载官方 Build303 entry.swf，确认内容 SHA 与已分析文件一致；适配以实际内容 SHA 为准。

## 游戏真实显示状态

公开客户端的 PlayerModel 有 otherPlayersBodyVisible 属性；GetOtherPlayersBodyVisibleCommand 读取，SetOtherPlayersBodyVisibleCommand 写入。HUD 通过 UpdateStateBarCmd 更新按钮图标与提示。隐藏时保留队友，与截图中的游戏按钮语义一致。

这些类运行在 ActionScript 虚拟机中，不等同于网页全局 JavaScript 函数。普通 executeJavaScript 或调用一个猜测的 HTML 方法名，不能跨越这个运行环境。Flash CallFunction 也只能调用已注册的回调，不提供任意类反射入口。

## EasyLauncher 接入范围

src/flash/EasyPlayerVisibility.as 是独立编写的最小桥，只注册 easyVisibilityReady、easyVisibilityRead、easyVisibilitySet 三个固定回调；没有任意类名、命令名或通用执行入口。编译后的 visibility.abc 由项目自己的构建脚本生成，运行时不需要 Java 或 FFDec。

visibility-resource.js 使用本程序 guest 的内部调试会话，在响应阶段处理 res.huoying.qq.com/NarutoBeta*/entry.swf。只有状态 200 且原始 SHA-256 为 fe6b545aeacb03e481a46a6d8430d2842f9c1d11ce78913b45095361dcd7c2f3 才插入独立 ABC。原游戏标签和字节码不变；未知内容、失败响应、证书错误和异常均保留原请求。补丁不写入磁盘缓存。不设置系统代理，不安装 CA，不关闭 TLS 校验，不改 Windows 设置，不处理登录/账号网关，不修改游戏完整性检测逻辑。

PlayerVisibility 在各个正常页面/iframe 的主世界等待握手及 selfPlayer 就绪，调用 SetOtherPlayersBodyVisibleCommand(false)，读回 otherPlayersBodyVisible=false 后才记录隐藏成功。每个模型只设置一次，保留随后手动切换的选择；模型重建/刷新重新应用。关闭偏好会恢复显示，再开启会隐藏。默认开启，画质默认低。

首次实测发现人物隐藏时工具栏尚未完成异步加载，一次性的 UpdateStateBarCmd 会被忽略。现在 read 会独立同步 HUD：通过 ActionScript 显示树定位已就绪的 StateBarView 及 otherPlayerVisibleBtn，调用原视图的 updatePlayerVisBtn，只更新动画标签与提示。读取 MovieClip.currentLabel 为 show/hide 后才标记图标同步成功。此过程不重新设置人物状态，也不发送鼠标事件。查找次数有上限并缓存对象；工具栏重建时重新定位。

## 当前代码状态

旧 player-visibility-match.js、player-visibility-icons.json、识图控制器、旧截图/点击集成脚本及相关测试已删除。player-visibility.js 现为上述直接桥接控制器。通用界面截图 QA 与原有 Esc 快捷键独立于隐藏功能，继续保留。

本轮不打包，旧 dist 不变。开发版使用 .dev-session/data；正常 dev 重置该目录，dev:keep 保留登录。修正图标时已用 dev:keep 重新启动，未清理该次登录数据。

## 验证

- npm test：19 通过、0 失败、1 项因当前环境无法创建链接而跳过。
- npm run test:player-visibility 和追加 -- --flash32：两份内置 PPAPI Flash 均通过真实 AS3 集成测试。包含 webview、跨域 iframe、同一调试会话中的画质控制器、延迟工具栏、真实 MovieClip hide 标签、工具栏重建、模型重建、手动覆盖、开关与刷新。夹具的模型/命令/工具栏由本项目独立编写，不含游戏模块。测试强制禁止截图和模拟输入。
- .cache/verification/visibility-system.json、visibility-bundled.json 为机器可读结果。
- 用户首次在开发版进入真实主城已确认人物自动隐藏，应用日志也读回 false。随后用户确认重开设置会同步图标，定位到工具栏晚加载；修正后以 dev:keep 保留登录数据重启，用户已再次确认“首次进入就自动带斜杠了”，完成真实主城的首次进入验收。
