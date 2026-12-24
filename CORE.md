## 1.7.14 独立会话第二阶段 · 2026-12-24

仅 PC 测试分支。desktop.diagnostics 增加 Flash 帧间隔统计。提前读取同版本已校验特效，合并并发磁盘读取，异步处理战斗组件。沿用现有诊断和缓存开关，配置 v1 不变。iOS 未同步。详见 ROADMAP.md。

## 1.7.14 独立会话对照试验

PC 专用。沿用 desktop.dashboard、配置 v1 和原有游戏桥。会话换代与内存预算仅在试验分支启用，详见 ROADMAP.md。

# 续火 1.7.14 核心与平台分工

PC 本机正式版。共享核心 1.7.14，35 项功能，配置 v1。desktop.dashboard 仅 PC。PC 战斗资源按当前阵容及版本复用技能特效，关闭模式退出文件服务。取消、切换、失配和异常时回到游戏原加载路径。Windows 文件与浏览器请求由平台层管理，iOS 保留现有 AIR 路径，未同步或发布。

## 1.7.0 基线

本版本基于 PC 正式版 1.6.1 的提交 5ccdaef。PC 为主，iOS 跟进。PC 使用本地 CommonJS 模块，导出和差异检查仅在开发阶段执行。共享层不创建线程、定时器、进程或网络请求。

## 新增功能的顺序

1. 先定义 PC 目标、触发入口、游戏指令、状态确认、取消条件、多开占用与性能预算。列出 iOS 前台恢复、触摸及可用游戏接口的差异。
2. 在 src/shared/core/features.js 登记稳定 ID、能力和配置范围。日常任务的选项、类型、默认值放在 src/shared/daily-tasks.js。PC 通过 task-services.js 装配服务。只在 PC 可用的功能使用 desktop 范围。
3. 共用配置和时间计算分别在 config.js、calendar.js 中维护。调度时钟、命令调用、数据读写、加密和系统能力归平台实现。更新活动时间还须检查 Flash 侧时间保护和界面显示。
4. 运行 npm test、npm run check 和 npm run core:export。测试版验证后再发布 PC，无需等待 iOS。共享接口或行为变化时更新核心版本，配置不兼容时单独升级 profileVersion 并提供迁移。不要用客户端版本号推断配置版本。
5. iOS 接入时保存上一次已适配的 manifest.json。在 PC 项目运行 npm run core:export -- <旧清单路径>，阅读 dist/shared-core/版本号/ios-review.md。清单只反映共享模块和定义变化，PC 平台专属实现的改动另查发布说明。

## iOS 接入约定

将同一次导出的 core.js 和 manifest.json 随应用打包。构建时校验 SHA-256，在 WebKit 本地页面先载入 core.js，通过 globalThis.KeepTheFireCore 使用 registry、config、calendar、daily。勿在设备上远程下载执行代码。无需引入 Electron 或桌面工作区。

registry.assess 仅判断能力声明，不代表通过测试。由 iOS 适配层维护经验证的完整功能 ID 列表。config.executionView(1, profile, verifiedIds) 返回仅供执行的 view 和需提示的 blocked。未验证的操作默认关闭，不能把过滤后的视图回写到云端。跨端同步仍使用原始 v1 日常和限时配置，不含登录、进度或本机凭证。iOS 0.3.17 在 easy-ios/build-core.cjs 中校验 easy-ios/manifest.json，配置导入和平台差异见 easy-ios/PARITY.md。

## 验证边界

Node 隔离环境与桌面 Chromium 验证不等同于 iOS 真机。逐项记录 iOS 构建、设备和实战结果。运行状态面板显示核心版本、配置版本和登记数量，数量不代表全部功能已完成跨端适配。
