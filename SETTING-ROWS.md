# 续火启动器设置规范

每个设置项在 launcher.html 中使用一个 label 和一个带唯一 id 的 input 或 select。在 setting-help.js 的 descriptions 中以同一 id 登记标题和独立说明。说明应写清用途、适用范围、何时生效，以及可能造成的消耗或覆盖。刷新和重启要求写在说明内，动态状态可另列。

设置行左侧显示名称，右侧依次放置说明按钮和控件。行高至少 42 px，说明按钮 46 × 30 px，开关 34 × 20 px，间隔 10 px。开关复用 ui-common.css。宽度不足时字段类控件换行，开关保持右对齐。快捷键额外保留清除键位置。

动态模块挂载后调用 window.EasyHelp.mountRows(panel)。使用标准 setting-row、setting-caption 和 setting-controls，避免局部重写开关尺寸。点击说明只弹出对应文字，点击行标题切换或聚焦关联控件。键盘应可单独访问说明和控件。

提交前运行 node --test tests/setting-rows.test.js。检查浅色和深色主题、100%、125%、150% 缩放、长名称换行、开关选中和关闭状态。新功能还需检查保存、重启和禁用后的表现。
