# v3cork · 在 T3 Code 里完成一次验收

[返回首页](../README.md) · [English](../README.en.md) · [会话侧栏](#personalize) · [搜索](#search-and-edit) · [跳转](#lua-pinpoint) · [差异](#review-changes) · [Git](#git-actions)

[25 秒总览 · 下载 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/overview.mp4)。点击下方动图可打开对应的高清 MP4。每段都保留中英字幕。总览全程同屏，分项视频会短暂放大操作区域。

录制使用 T3 Code 0.1.18 的会话卡片、消息列表、文件面板与插件组件。演示外框和输入区由隔离测试环境搭建，使用虚构对话、模拟的宿主数据与临时项目。搜索、差异、导航和 Git 操作运行在示例文件或临时仓库上。模型请求只涉及示例代码，Git 远端也在本机。片中剪短了等待时间，不能用来测量响应速度。

## Personalize

**会话侧栏与偏好** · [31 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/personalize.mp4)

看左侧的「完成提示音」和「整理飞行记录」。拖动后留下的空位不会让其他会话往上挤。新建的「重置边界测试」填入最靠上的空位。

[![会话卡片留空和互换，新增会话补位，归档单个会话，查看用量与外观设置。](media/personalize.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/personalize.mp4)

`00:00` 拖动与交换　·　`00:09` 新会话补位　·　`00:12` 搞定即归档　·　`00:16` 精简输入框　·　`00:19` 周额度　·　`00:21` 详情与开关

## Search and edit

**搜索、引用与编辑** · [30 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/search-and-edit.mp4)

从会话右上角的木塞图标打开工作区。`⌘ P` 查文件名，`⌘ ⇧ F` 搜文件内容。单击只改变预览，双击或 Enter 才进入文件。选中代码后留意中间草稿的变化。

[![从 T3 会话打开工作区，检索源码、引用选区并切换行注释。](media/search-and-edit.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/search-and-edit.mp4)

`00:00` 从会话打开　·　`00:04` 快速查文件　·　`00:10` 搜索和预览　·　`00:16` 文件内查找　·　`00:19` 引用到草稿　·　`00:23` 编辑和注释

## Lua Pinpoint

**从调用跳到定义，再从声明反查调用** · [31 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/lua-pinpoint.mp4)

查找 `renderProgress` 的调用者。引用列表出现在声明下方，方向键切换预览，底边可以拖动，Enter 进入选中的位置。样例有 5 处调用，这次模型返回了 4 处。最后在设置中预览 `Flight.panel` 的类型约定。涉及重构时建议再用全文搜索核对。

[![Lua 定义、缓存文档、可调整高度的引用预览、局部变量和项目约定。](media/lua-pinpoint.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/lua-pinpoint.mp4)

`00:02` 定义　·　`00:04` 缓存悬停　·　`00:08` 调用列表　·　`00:17` 重复查询　·　`00:19` 局部变量　·　`00:22` 模型、缓存和项目规则

## Review changes

**本地改动和提交历史** · [28 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/review-changes.mp4)

分清两次修改。工作区把任务目标从 8 圈改为 12 圈，之前的提交负责给进度比例设置上限。两侧都能选中代码并引用。双击变更文件，把这个版本留在普通源码旁。

[![检查工作区差异，引用一行，沿提交图选中合并节点，切换比较父提交并固定历史差异。](media/review-changes.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/review-changes.mp4)

`00:01` 工作区　·　`00:06` 划选与引用　·　`00:11` 差异内搜索　·　`00:13` 提交图　·　`00:17` 选择父版本　·　`00:20` 筛选和固定比较

## Git actions

**分支、同步和节点操作** · [60 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/git-actions.mp4)

演示中本地 `main` 跟踪远端 `feature/live`，两个分支名称不同。核对来源和目标以后才推送。接下来创建验证分支，单独应用提示音提交，再比较几种撤销方式。实际项目请先阅读 [Git 操作边界](DESIGN.md)。

[![查看远端分支，确认异名推送、获取与快进，建分支，在提交图上执行 Cherry-pick、Revert、Drop 与 Reset。](media/git-actions.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/git-actions.mp4)

`00:01` 浏览分支　·　`00:05` Push　·　`00:11` Fetch　·　`00:15` Pull　·　`00:20` 创建和切换　·　`00:29` Cherry-pick　·　`00:37` Revert　·　`00:42` Drop　·　`00:50` Reset
