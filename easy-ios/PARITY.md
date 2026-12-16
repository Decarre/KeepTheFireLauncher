# iOS 与 PC 功能对照

PC 1.7.0 · iOS 0.3.16 · 配置 v1。以模拟测试和源码检查为依据，尚未在真机验收。

| ID | 功能 | 接口 | iOS 状态 |
|---|---|---|---|
| daily.double-arena | 羁绊对决 | game.arena | 已接入，模拟验证启动与停止 |
| daily.arena-ranked | 竞技场（段位） | game.arena | 已接入，模拟验证启动与停止 |
| daily.arena-casual | 竞技场（休闲） | game.arena | 已接入，模拟验证启动与停止 |
| daily.arena-first-win | 竞技场（忍者首胜） | game.arena | 已接入，模拟验证启动与停止 |
| daily.escort | 押镖 | game.escort | 已接入，模拟验证启动与停止 |
| daily.weekend-pursuit | 周末追击任务 | game.weekendPursuit | 已接入，模拟验证启动与停止 |
| daily.wanted | 通缉任务 | game.wanted | 已接入，模拟验证启动与停止 |
| daily.befall | 强者降临 | game.befall | 已接入，模拟验证启动与停止 |
| daily.ranked-battle | 排位战 | game.rankedBattle | 已接入，模拟验证启动与停止 |
| daily.survival | 生存演习 | game.survival | 已接入，模拟验证启动与停止 |
| daily.ninja-quiz | 忍者测验 | game.ninjaQuiz | 已接入，模拟验证启动与停止 |
| daily.sealed-ninja | 封印忍者 | game.sealedNinja | 已接入，模拟验证启动与停止 |
| daily.team-dungeon | 组队副本 | game.teamDungeon | 已接入，模拟验证启动与停止 |
| daily.abundance | 丰饶之间刷铜币 | game.abundance | 已接入，模拟验证启动与停止 |
| timed.battlefield | 仙界战场 | game.fairy | 已接入，仅前台调度 |
| timed.arena | 仙界竞技场 | game.fairy | 已接入，仅前台调度 |
| timed.autoWar | 普通忍界大战 | game.gvg | 已接入，仅前台调度 |
| timed.autoCross | 跨服忍界大战 | game.gvg | 已接入，仅前台调度 |
| timed.beast | 组织通灵兽 | game.boss | 已接入，仅前台调度 |
| timed.fox | 九尾入侵 | game.boss | 支持手动进场，定时进场待适配 |
| game.trusteeship | 日常结束后托管 | game.trusteeship | 本机可选，导入时关闭 |
| ninja.pins | 忍者置顶 | game.pins | 已接入，排序与持久化待实测 |
| shop.potions | 自动购买药水 | game.shop | 已接入，默认关闭，购买待实测 |
| shop.exchange | 商店兑换 | game.shop | 已接入，模拟验证 18 项商品与取消 |
| quiz.meow | 喵问答 | game.quiz | 待适配 |
| game.effects | 战斗资源修复 | game.assets | 完整缓存和特效修复待适配 |
| sync.plans | 加密配置同步 | storage.webdav | WebDAV 与加密配对待适配，仅支持本机文件导入 |
| backup.local | 本机加密备份 | windows.dpapi | 仅 PC |
| desktop.windows | 多开与后台帧率 | windows.guest | 仅 PC |
| desktop.hyol | 签到助手 | windows.exe | 仅 PC |
| desktop.record | 操作录制与回放 | windows.input | 仅 PC |

## 验证与边界

- 日常队列由用户启动，按 QQ 与区服分开。角色或会话变化时清理旧请求。PC 的本地模板与跨重启进度恢复尚未接入 iOS。
- 忍战使用共享北京时间周历，周三、周六 19:30 起检查，23:00 截止。进场后读回状态。切后台时撤销限时调度，回到前台重新检查。
- 购买需确认，切换角色或取消后停止后续操作。发生超时请先在游戏内核对。
- 未经真机验收的跨端开关由 transfer.js 的 verifiedImports 控制，当前为空。禁止将过滤结果用于覆盖云端原配置。
