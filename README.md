<p align="center"><img src="docs/media/v3cork.png" alt="" width="80"></p>
<h1 align="center">v3cork</h1>
<p align="center"><strong>一款 T3 Code 插件，让你在对话旁边查调用、看左右差异，选中代码就能引用。</strong><br>
平时让 AI 写代码，自己负责验收？审阅时可以少开 VS Code 和 Fork。</p>
<p align="center">
  简体中文 · <a href="README.en.md">English</a> · <a href="#安装">安装</a> · <a href="docs/DEMOS.md">演示</a> · <a href="docs/BENCHMARKS.md">实测</a> · <a href="#快捷键">快捷键</a> · <a href="docs/PRIVACY.md">隐私</a> · <a href="CHANGELOG.md">v0.10.1</a>
</p>

[![同样开着 T3 Code，VS Code 加 EmmyLua 和 Fork 额外占用 1,865 MiB，v3cork 工作区增加 182 MiB，相差 1.64 GiB。](docs/media/memory-zh.svg)](docs/BENCHMARKS.md)

**这次实测，审阅代码少用 1.64 GiB，约占原来额外内存的 90%。** 跨文件查引用时，EmmyLua 预热后首次用时 55 ms，v3cork 首次调用模型用时 1.59 秒，命中缓存后用时 2.45 ms。

[查看三轮实测](docs/BENCHMARKS.md) · 10,000 个合成 Lua 文件 · M2 / 8 GB · 不计 T3 基础开销和模型服务

[![完整的 T3 Code 窗口。将当前会话拖到首格，搜索 Lua 调用，打开提交图和左右差异，再把一行代码引用到原会话。](docs/media/overview.gif)](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/overview.mp4)

<p align="center">
  <a href="https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/overview.mp4"><strong>观看或下载 25 秒总览</strong></a> · 中英字幕 · 无声 · 虚构项目
</p>

## 什么时候适合用 v3cork

| 你要做的事 | 这次实测与取舍 |
| --- | --- |
| 验收 AI 的一次修改 | 左侧整理会话，右侧看源码和 Git，中间的草稿直接接收选区、路径与行号。浏览历史无需切换分支 |
| 偶尔跳转和查引用 | 无需常驻 Lua 语言服务器。通过 `require` 能直接定位的跨文件定义，首次 214 ms，重复 1.7 ms。文件内的局部变量直接在本机解析 |
| 搜文件和查文本 | `⌘ P` 首次按完整文件名查找用时 17 ms。`⌘ ⇧ F` 首次全文搜索找到两处匹配，用时 92 ms。两种搜索都不调用模型 |
| 连续重构、补全、调试或处理复杂冲突 | 建议保留专用工具。EmmyLua 预热后首次查定义只需 29 ms。模型可能漏掉动态调用，重构前应交叉核对 |

这里计时到查询接口返回结果，未计入界面绘制。内存比较扣除了两边共用的 T3 基础开销，节省比例仅适用于本次工作流。详见 [分项数据与复现脚本](docs/BENCHMARKS.md) 和 [模型数据范围](docs/PRIVACY.md)。

## 从对话到代码

“目标从 8 圈改成 12 圈，第 13 圈还会播放徽章动画吗？” 在右侧搜索 `renderProgress`，从调用跳到定义，再看上次提交。选中 `laps >= TARGET`，点引用，文件名和行号就会出现在原会话的草稿中。由你决定什么时候发送。

| 在 T3 Code 里做什么 | 直接在 GitHub 看 | 高清视频 |
| --- | --- | --- |
| 挪动会话、交换位置、新会话补空位、搞定即归档，调整用量和外观 | [会话侧栏与偏好](docs/DEMOS.md#personalize) | [31 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/personalize.mp4) |
| 按文件名打开、跨文件搜内容、预览命中行、划选引用和一键注释 | [搜索与编辑](docs/DEMOS.md#search-and-edit) | [30 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/search-and-edit.mp4) |
| 跳到定义、反查调用、浏览缓存文档、按需注入项目约定 | [Lua Pinpoint](docs/DEMOS.md#lua-pinpoint) | [31 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/lua-pinpoint.mp4) |
| 看本地改动、浏览提交图、选择合并父版本、固定左右差异 | [差异与历史](docs/DEMOS.md#review-changes) | [28 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/review-changes.mp4) |
| 核对同步方向、创建和切换分支，使用 Cherry-pick、Revert、Drop、Reset | [Git 操作](docs/DEMOS.md#git-actions) | [60 秒 MP4](https://github.com/tonewworld/v3cork/raw/refs/heads/main/docs/media/git-actions.mp4) |

## 安装

已安装过旧版的用户可先看 [仓库更名与迁移](docs/SETUP.md#仓库更名)。

**当前适配 macOS Apple Silicon 上的 T3 Code (Beta) 0.1.18。** 这是第三方自定义前端，使用桌面客户端的权限。脚本校验并复制本机已安装的前端，保留官方应用和更新器。安装前请确认信任本项目，并保存草稿与编辑。

```sh
git clone https://github.com/tonewworld/v3cork.git
cd v3cork
python3 -B t3plugins.py status
```

**只用会话插件** 需要 Python 3.9+。首次运行 `python3 -B t3plugins.py install` 即可。会话插槽、精简输入框、会话详情、归档和用量卡都能单独使用。

**同时启用右侧工作区** 还需要 Node.js 22+、Git 和 ripgrep（`rg`）。在本机 T3 Code 会话里请助手调用 `t3_environment_read`，取返回的 `environmentId`。将下面两项换成本机环境 ID 和 T3 项目的实际根目录。

```sh
T3_ENVIRONMENT_ID='your-local-environment-id'
PROJECT_ROOT="$HOME/Projects/Orbit"
python3 -B t3plugins.py install --environment-id "$T3_ENVIRONMENT_ID" \
  --workspace "$PROJECT_ROOT"
python3 -B t3plugins.py check
```

- T3 已打开时，在 **查看 → 使用自定义前端** 选择安装命令输出的目录并确认。否则下次启动时生效。进入已登记项目，点击会话右上角的木塞图标打开工作区。
- 多个项目可以重复传 `--workspace`。未登记的项目沿用 T3 原生文件面板。已有登记后，无参数 `install` 会沿用原来的项目和模型设置。
- 在 **设置 → 外观** 单独调整各插件。开关保存到本机，按提示重新加载窗口。可选的 VS Code 链接默认关闭，之前明确保存的选择会保留。
- `python3 -B t3plugins.py restore` 恢复安装前的前端选择，卸载工作区监听器。紧急恢复可用「View → Restore Bundled Frontend」。详见 [安装、升级与恢复](docs/SETUP.md)。

## 快捷键

| 快捷键 | 使用位置和效果 |
| --- | --- |
| <kbd>⌥ ↑</kbd> / <kbd>⌥ ↓</kbd> | 聚焦会话卡片时，在插槽间上下移动。拖动中按 Esc 取消 |
| <kbd>⌘ P</kbd> | 平铺查找文件，优先源码和常用文件。↑ ↓ 选择，Enter 打开 |
| <kbd>⌘ ⇧ F</kbd> | 全局搜索。单击或方向键预览，双击或 Enter 打开 |
| <kbd>⌘ F</kbd> | 在当前文件或左右差异中查找 |
| <kbd>⌘ Enter</kbd> / <kbd>⌘ 单击</kbd> | Lua 源码中从使用处查定义，从声明处查引用。↑ ↓ 预览，Enter 进入 |
| <kbd>⌘ /</kbd> | 切换行注释。文件默认只读，首次编辑前需要确认 |
| <kbd>⇧ F10</kbd> | 在提交列表打开节点菜单，也可以右键点击提交 |
| <kbd>⌘ ⇧ B</kbd> | 展开或收起会话详情。选择完全隐藏后禁用 |
| <kbd>Esc</kbd> | 收起搜索、引用列表或尚未执行的弹窗 |

## Lua Pinpoint

局部变量和明确的定义优先在本机解析。遇到需要判断的候选时，所选模型会收到部分源码、候选信息与匹配的项目规则。悬停只读缓存，搜索和 Git 浏览无需模型。历史差异可以划选引用，智能跳转目前限于工作区 Lua 源码。

打开「代码 → Lua Pinpoint 设置」，选择 Magpie、Codex CLI、DeepSeek 或 OpenAI 兼容接口。给项目写一条小规则，就能说明框架里的特殊约定。

```json
[
  {
    "name": "进度面板",
    "symbols": ["renderProgress"],
    "prompt": "Flight.panel 指向 OrbitPanel 实例。"
  }
]
```

先点源码中的目标符号，再选「预览当前符号」。预览只在本机运行，每次查询最多附带两条命中的规则。详见 [模型、密钥与缓存](docs/SETUP.md#pinpoint) 和 [数据范围](docs/PRIVACY.md)。

## 审阅与 Git

浏览分支只改变提交列表。单击变更文件预览，双击把差异固定到源码旁。选中任意一侧都能引用到当前草稿，历史引用会携带版本信息。

Pull 只允许快进，Push 要核对本地来源和远端目标。Drop 和 Reset 会改写当前本地分支，执行前要求工作区干净，确认后先创建备份分支。冲突请用外部 Git 工具处理。详见 [操作范围与限制](docs/DESIGN.md)。

## 0.10.0 的性能变化

在同一个临时仓库里，连续发出 3 次没有文件改动的通知，旧版重建了 3 次差异视图，新版重建 0 次。搜索 1,600 个匹配时，结果列表的 DOM 元素从 6,405 个降到 211 个。测试场景、内存口径和复现命令见 [验证记录](docs/VALIDATION.md)。

[工程实现](docs/ENGINEERING.md) · [版本锁](versions.json) · [第三方代码与许可](docs/THIRD_PARTY.md)
