# 安装、升级与恢复

[首页](../README.md) · [演示](DEMOS.md) · [隐私](PRIVACY.md) · [验证](VALIDATION.md)

## 选择安装范围

| 需要的功能 | 本机要求 | 首次安装 |
| --- | --- | --- |
| 会话卡片、输入框、详情、归档、用量、可选 VS Code 链接 | macOS Apple Silicon、T3 Code (Beta) 0.1.18、Python 3.9+ | `python3 -B t3plugins.py install` |
| 上述功能和右侧代码、搜索、Lua 导航、Git | 额外需要 Node.js 22+、`/usr/bin/git` 和 ripgrep | 传入环境 ID 和可信项目根目录 |

在仓库根目录运行命令。安装工具默认读取 `/Applications/T3 Code (Beta).app`，也可以传 `--app` 指定本机同版本应用。安装前会检查平台、版本、文件完整性和适配位置。若发现不兼容或已选用其他工具生成的自定义前端，请先处理提示。不要跳过校验。

## 登记工作区

在本机 T3 对话里请求「调用 `t3_environment_read`，只展示本机的 `environmentId`」。将下方变量替换成本机值，路径需要匹配 T3 打开的项目根目录。避免把整个个人主目录登记为工作区。

```sh
T3_ENVIRONMENT_ID='your-local-environment-id'
PROJECT_ROOT="$HOME/Projects/Orbit"
python3 -B t3plugins.py install \
  --environment-id "$T3_ENVIRONMENT_ID" \
  --workspace "$PROJECT_ROOT"
python3 -B t3plugins.py check
```

启动 T3 后进入登记过的项目，从会话右上角的木塞图标打开工作区。若安装时 T3 正在运行，先保存编辑，再用 **View → Use Custom Frontend** 选择命令输出的安装目录并确认信任。`status` 核对磁盘选择和完整性，`check` 还会唤醒工作区服务，验证本机连接、配置和仓库访问。两者都无法直接证明当前窗口已经载入新版本。只安装会话插件时使用 `status`。

| 选项 | 用途 |
| --- | --- |
| `--workspace` | 可多次使用。项目本身是 Git 仓库时登记自身，否则检查其直接子目录 |
| `--repo` | 追加已登记项目下的嵌套仓库或工作树。工作树在 T3 作为独立项目打开时，单独传 `--workspace` |
| `--project-file` | 指向项目根目录里的 `.code-workspace` 文件。读取文件夹、Lua 检索目录、排除项和项目规则 |
| `--import-vscode` | 从 VS Code 用户设置一次性读取支持的 Lua Pinpoint 配置，包含可能配置的 Magpie 地址。不会启动 VS Code |
| `--node`、`--rg` | 为工作区服务明确指定可执行文件路径 |
| `--magpie-url`、`--external-url` | 分别登记 Magpie 和兼容接口的地址。使用 HTTPS 或回环 HTTP，地址内不要包含凭据、查询参数或片段 |

## Pinpoint

在工作区 Lua 源码中打开「Lua Pinpoint 设置」，可以按项目调整模型 ID、推理强度、超时、阈值、项目语义和缓存。推理强度的适用范围取决于提供方。已有项目通过界面保存的设置优先于安装时的初始值。

- **Magpie** 默认连接 `http://127.0.0.1:3425/v1`。先在本机启动提供方，填写它实际支持的模型 ID。
- **Codex CLI** 使用登记时能找到的 `codex` 程序和对应的本机登录状态。
- **DeepSeek** 使用内置接口配置。使用 **OpenAI 兼容接口** 前先用 `--external-url` 登记服务地址。
- 需要密钥时，用下方命令在终端中交互输入。按需将 `compatible` 改为 `magpie` 或 `deepseek`。输入空值可移除当前地址的密钥。密钥以用户私有文件保存，详见 [隐私说明](PRIVACY.md)。

```sh
python3 -B t3plugins.py key --provider compatible
```

项目语义使用 JSON 数组。先点源码里的符号，再在设置里预览当前符号。预览只做本机检索。以下规则只用于查找 `renderProgress` 的引用。

```json
[
  {
    "name": "飞行仪表盘",
    "mode": "references",
    "symbols": ["renderProgress"],
    "prompt": "Flight.panel 指向 OrbitPanel 实例。"
  }
]
```

支持 `definition`、`references` 和 `both` 三种模式。每条规则需要 `prompt`，并提供 `file`、`symbols`、`line`、`receiver`、`context` 或 `candidates` 中至少一种匹配条件。最多保存 32 条，每次最多附带 2 条。可确定的本地绑定直接返回。缓存默认保留 30 天，可设为 1 到 180 天或手动清空。

## 调整会话界面

打开「设置 → 外观」。开关按设备保存，修改开关后在各窗口按提示重新加载。设置只影响相应插件，模型强度和速度仍由 T3 原生菜单控制。

- **会话插槽** 在普通列表提供至少 32 格。拖到空位可以留出间隔，拖到已有会话上则交换。新会话从顶部补第一个空位。拖到边缘时可滚动。不同项目和环境筛选各自保存位置。搜索、分组和草稿保留本身的布局。启用时接管普通会话置顶和排序，关闭后保留原置顶记录。单独安装的会话插槽主题需在主题设置中切回。
- **Quiet Details** 默认收起，分别记住每个会话是否展开。完全隐藏时关闭详情入口和快捷键。也可以选择跟随官方。
- **精简输入和工具栏** 可分别隐藏麦克风及听写快捷键、缩短默认输入提示、收起详情和终端按钮。保留建议、审批和终端快捷键。
- **搞定即归档** 对主窗口单会话操作生效。沿用归档确认偏好和运行中保护，已归档会话可从 T3 设置恢复。多选、分组和自动搞定继续走原流程。
- **用量** 保留 T3 原生周额度卡，显示订阅名和本机时区的重置时间。多个账户取最近一次重置。没有周额度数据时不会创建额外的卡片。
- **VS Code 链接** 仅处理支持的本机代码链接。显式打开后优先在 VS Code 中定位到行列，无法打开时回到 T3 预览。网页、文档、媒体、远程环境和快捷菜单仍按原方式打开。

## 仓库更名

项目更名为 v3cork 后，已有用户可以保留 `~/.t3/t3-plugins/`、插件设置和工作区登记。仓库目录名不影响使用。

若你的克隆来自更名前的版本，先保留本地改动。旧提交的作者邮箱已更新，提交 ID 和旧标签的对象 ID 随之变化。最简单的迁移方式是将新仓库克隆到另一个目录，并在新目录运行安装命令。需要保留旧克隆的开发者可用下方命令切换远端和检查差异。请勿把旧历史重新推送到主分支。

```sh
git remote set-url origin https://github.com/tonewworld/v3cork.git
git fetch --no-tags origin
git diff --stat HEAD origin/main
```

## 升级和恢复

1. 在本地取得与 T3 版本匹配的新代码后，执行 `python3 -B t3plugins.py install`。已有工作区登记时，这会复用原先的授权范围和本机配置，重新分配连接令牌和端口。要改变登记范围，请重新传入环境 ID 及完整的项目和服务选项。
2. 使用菜单选择新目录，或在下次启动时载入。已打开旧版工作区且登记范围相同，也可在保存草稿和编辑后使用下方命令。请传入 T3 的查看菜单显示的「当前已加载目录」。命令会检查两份安装快照，备份旧目录后原子替换。窗口会重新加载，临时标签可能丢失。
3. `python3 -B t3plugins.py restore` 恢复工作区安装前的前端选择，卸载本机监听器。只安装会话插件时恢复内置前端。如需立即回到官方界面，可通过 **View → Restore Bundled Frontend** 切换。仅切换菜单仍会保留工作区监听器。

```sh
python3 -B t3plugins.py refresh --loaded-frontend "$LOADED_FRONTEND"
```

升级官方桌面版本后，旧适配器可能失效。插件尝试退回内置前端。若无法载入，请用桌面恢复菜单，等待适配新版。`build` 仅在仓库的 `dist/` 下生成无本机授权的测试构建。请勿上传生成的前端、用户配置和安装目录。
