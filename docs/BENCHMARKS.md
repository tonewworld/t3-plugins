# v3cork 在代码审阅时用了多少内存

[首页](../README.md) · [English](#english) · [原始数据](benchmarks/macos-m2.json) · [复现脚本](../scripts/bench/)

**T3 Code 已经打开，审阅一次 Lua 改动还要额外占用多少内存？** 在这台 M2 上，另开 VS Code、EmmyLua 和 Fork 约需 1,865 MiB。打开 v3cork 侧栏、看差异和提交、查定义及引用后，增加约 182 MiB。两种方式相差 **1.64 GiB（约 90% 的额外内存）。**

如果你本来就会一直开着 VS Code 或 Fork，保留的进程仍会占用内存。只停用 EmmyLua，也不能省下整个编辑器的开销。

## 内存拆分

内存单位为 MiB。每项取 7 次采样的中位数，最后一列再取 3 轮的中位数。汇总数先按轮计算，再取中位数，各列经过四舍五入。首页差值和百分比用两套方案各自的中位数计算。

| 进程或计算项 | 第 1 轮 | 第 2 轮 | 第 3 轮 | 中位数 |
| --- | ---: | ---: | ---: | ---: |
| VS Code 整个进程树，含 EmmyLua | 1,647.2 | 1,900.7 | 1,808.8 | 1,808.8 |
| 其中的 `emmylua_ls`，已计入上一行 | 591.8 | 684.4 | 678.9 | 678.9 |
| Fork 进程树 | 64.8 | 61.8 | 56.5 | 61.8 |
| **外部工具合计** | 1,712.0 | 1,962.5 | 1,865.3 | 1,865.3 |
| 隔离的 T3 前端，打开工作区前 | 251.4 | 249.5 | 251.1 | 251.1 |
| 同一前端打开工作区后，含本机服务 | 433.9 | 432.4 | 432.6 | 432.6 |
| 其中的 Node 工作区服务，已计入上一行 | 25.2 | 24.8 | 25.5 | 25.2 |
| **v3cork 工作区增量** | 182.5 | 182.9 | 181.5 | 182.5 |
| 各轮差值 | 1,529.5 | 1,779.6 | 1,683.8 | 1,683.8 |

- **对照组** 每轮使用新的 VS Code 配置，只额外载入官方 [EmmyLua](https://marketplace.visualstudio.com/items?itemName=tangzx.emmylua)，打开 `Main.lua`，激活后等待 20 秒，查定义和引用，再等 5 秒采样。Fork 独立打开同一个仓库，等待 10 秒，检查 Git 跟踪记录确认已在样本目录执行仓库操作后采样。两款应用分时运行，将两份读数相加。
- **v3cork** 独立隐藏的 Electron 窗口载入本机 T3 前端构建，等待 5 秒采样。再挂载原生文件面板，查看工作区文件、左右差异和提交历史，回到源码查定义、引用和搜索，等待 5 秒后再次采样。计算时从第二次的前端与 Node 服务合计中扣除第一次的前端。宿主会话权限和读文件桥由固定测试数据代替。插件启动代码也在基线里，数值衡量打开工作区的增量。
- **采样** 读取 macOS `proc_pid_rusage` 的 `ri_phys_footprint`，汇总指定根进程和当时仍在运行的子进程，每 500 毫秒一次。每轮轮换三组程序的启动顺序。没有强制垃圾回收或清空系统文件缓存。记录的是查询结束后短时间驻留的内存，未测峰值、长期闲置或整机剩余内存。
- **边界** 不含共同的 T3 会话后端、自动化驱动、独立的 Magpie 代理和远端推理。用户若需额外启动代理或本机模型，应另计它们的资源。其他系统任务和文件缓存可能影响结果。测试在隐藏窗口中运行，不能等同于不同屏幕尺寸、项目或插件组合的实测。

## 首次查询与重复查询

| 查询接口 | 首次中位数 | 三轮首次范围 | 重复中位数 |
| --- | ---: | ---: | ---: |
| EmmyLua 查定义 | 29 ms | 14 ms – 142 ms | 0.92 ms |
| v3cork 查定义，本地解析 | 214 ms | 212 ms – 219 ms | 1.7 ms |
| EmmyLua 查引用 | 55 ms | 46 ms – 119 ms | 1.04 ms |
| v3cork 查引用，首次经模型 | 1.59 s | 1.12 s – 1.67 s | 2.45 ms |
| v3cork 精确文件名搜索 | 17 ms | 16 ms – 19 ms | 1.4 ms |
| v3cork 全文搜索，两个匹配 | 92 ms | 92 ms – 112 ms | 92 ms |

首次指每轮新配置对该符号或搜索词的第一条请求。VS Code 已给语言服务 20 秒预热，v3cork 的服务也已因浏览 Git 启动。文件名、定义、引用各重复 10 次，共 30 次。全文搜索每轮重复 2 次，共 6 次。计时从调用接口开始，至收到结果结束。未计入启动、按键、界面防抖、编辑器绘制或实际滚动时间。

- VS Code 计时使用 `vscode.executeDefinitionProvider` 和 `vscode.executeReferenceProvider`。v3cork 从渲染器通过正常的本机 HTTP 接口发起请求，包括结果验证和传输。两种接口的开销和返回字段有差异。搜索两行只展示 v3cork 自身表现。
- 两边查询相同的 `Main.lua` 第 2 行 `orbit:clampOrbitLaps(13)`。定义位于 `Orbit.lua` 第 2 行，反查应只返回这一处调用。测试会校验目标路径、行号和数量，并剔除引用结果中可能附带的声明。v3cork 还检查了首次决策来自本地或模型、后续是否命中内存缓存。跨文件查引用用 Magpie 的 `codex/gpt-6-luna`，推理强度 `medium`。
- 这是单个有明确答案的例子，无法据此推断准确率。另一个 [演示项目](DEMOS.md#lua-pinpoint) 有 5 处方法调用，重录时模型返回了 4 处。涉及重构时应结合全文搜索核对。修改源码、切换分支或改动模型设置会影响缓存。

## 测试条件

- Apple M2，8 GB，macOS 27.3.1，Node.js v24.16.0，T3 Code (Beta) 0.1.18，独立 Electron 44.13.3，v3cork 0.10.1。
- VS Code 1.151.1，EmmyLua 0.9.41，`emmylua_ls 0.25.1`，Fork 2.66.7。
- 每轮新建同结构的本机 Git 仓库，包括 10,000 个合成 Lua 文件、379,932 行、8,863,902 字节、200 条提交和 1 处未提交变更。每个普通模块有 6 个方法。这些重复结构有利于控制变量，无法代表所有项目。机器上还运行过其他独立测试，采样按进程隔离，但调度竞争和内存压力仍可能影响读数。
- [0.10.0 的渲染与刷新对比](VALIDATION.md) 使用的是浏览器 JavaScript 堆与 DOM 计数，不能与本页内存数据相加。

## 复现

只需 Node.js 即可重新汇总已提交的匿名原始数据。

```sh
node scripts/bench/report.mjs docs/benchmarks/macos-m2.json
```

重新采样需要 Apple Silicon Mac、Xcode 命令行工具、T3 Code、VS Code、Fork、Git、ripgrep、Node.js 22+、Playwright 和独立 Electron。使用官方 VSIX 解压得到的 `extension` 目录，确保 `server/emmylua_ls` 可执行。测试会在临时目录创建项目和配置，启动隐藏窗口。运行前请自行关闭 Fork，脚本遇到已有实例会停止。脚本不会改写用户的 VS Code 配置或安装 T3 前端。

```sh
BUILD="$(python3 -B t3plugins.py build)"
export WORKSPACE_ELECTRON="/path/to/Electron.app/Contents/MacOS/Electron"
export PLAYWRIGHT_MODULE="/path/to/playwright/index.mjs"
EMMY="/path/to/extracted-vsix/extension"
node scripts/bench/run.mjs "$BUILD" "$EMMY" > result.json
node scripts/bench/report.mjs result.json
```

默认不调用模型，省略 v3cork 跨文件引用。复现本页完整数据时，在 `"$EMMY"` 后加 `--magpie`，本机需已提供 Magpie 服务。该选项允许将合成 Lua 片段发送到模型，可能产生费用。测试结束后只需保留统计 JSON。请勿上传本机用户目录或凭据。

## English

On this 8 GB M2, adding VS Code with EmmyLua and Fork to an existing T3 session cost an estimated **1,865 MiB**. The v3cork sidebar added **182 MiB** in a standalone Electron harness using the built T3 frontend. This is a **1.64 GiB** difference on the synthetic project, about 90% of the extra tool footprint. If the other apps stay open, their memory cost remains.

The first cross-file definition took 214 ms locally in v3cork and 29 ms in warmed EmmyLua. The first reference query took 1.59 s through Magpie in v3cork and 55 ms in EmmyLua. Repeating the same v3cork queries took 1.7 ms and 2.45 ms with memory hits. Timings end at the query API, before painting. All trials checked one known target. Dynamic calls can be missed. Cross-check a refactor with text search.

Each run generated 10,000 Lua files and 200 commits. We summed macOS physical footprints for each application tree, taking seven samples at 500 ms intervals and reporting the median of three rounds. We measured VS Code and Fork separately and added them. For the sidebar we subtracted the already bootstrapped frontend from the same frontend after review, including its Node service. The harness substitutes session permissions and file reads. It excludes the common T3 backend, test controller, model proxy and inference. These are post-query samples, not peaks or whole-system savings. A separate local model or proxy adds its own cost.

Use the commands above to summarize the [raw samples](benchmarks/macos-m2.json) or repeat the test. Close Fork first. The default run skips model-based references. Add `--magpie` after `"$EMMY"` to send only synthetic snippets to a configured local Magpie endpoint. Provider charges may apply.
