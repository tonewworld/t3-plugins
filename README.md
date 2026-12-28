# t3-plugins

T3 Code 桌面版的个人前端扩展，当前支持 macOS Apple Silicon 的 T3 Code (Beta) 0.1.18。每个 Git 标签对应一套可重建的插件和适配器，独立插件版本记录在 `versions.json`。

## 使用

- **Auto Reasoning** 在单模型 Codex 输入框旁显示 Auto。默认关闭，按环境、会话、模型实例和模型分别记忆。开启后在普通前台发送前按本地规则选 Medium、High 或 XHigh，只写入支持的推理档位。输入时预览档位，悬停查看原因。再次点击恢复开启前的档位，手动选档或键盘调档时自动退出。
- **Quiet Details** 在 Settings → Appearance → 会话详情中选择「默认收起」「完全隐藏」「跟随官方」。默认收起时可用原按钮或 ⌘⇧B，分别记住各会话是否展开。完全隐藏会同时去掉详情卡片、入口和快捷键。

Auto 主要匹配中英文任务词、长度及失败反馈。简短追问可参考本会话最近三条用户消息，分类可能出错。插件不保存正文，不调用额外服务，不更换模型。多模型、排队、运行中追加、特殊命令、显式 $技能、仅附件和自动压缩等路径使用 T3 原逻辑。T3 会将提交的模型选项记录到会话，其他客户端可能看到上次提交的档位。插件本机开关不会同步。

## 安装和恢复

需要 Python 3.9+。安装前请确认信任该版本的前端源码，自定义前端拥有桌面客户端的权限。建议先保存草稿并退出 T3，以免运行中的客户端重新保存设置。

```sh
python3 t3plugins.py install
python3 t3plugins.py status
```

重新打开 T3 生效。也可以仅运行 `python3 t3plugins.py build`，从桌面菜单 View → Use Custom Frontend… 选择输出目录，确认 Trust and Use。运行中的应用可同样切换到 install 输出的目录。status 检查磁盘上的选择和文件完整性。

- 随时从桌面菜单 View → Restore Bundled Frontend 恢复官方界面。退出 T3 后也可以用 `python3 t3plugins.py restore`，只清除此工具安装的前端选择。
- 安装目录和设置备份保存在用户目录下的 `.t3/t3-plugins/`，版本与内容指纹分目录。脚本仅修改桌面设置的 customFrontend，保留更新通道和其他设置。发现其他自定义前端会拒绝覆盖。
- 回滚时在干净工作区切换到对应 Git 标签，确认桌面版本匹配后再运行 install。也可直接从菜单选择已安装且兼容的旧构建目录。

## 官方更新与适配

官方应用、签名、后端、更新器均不改动。安装器只读复制已安装应用的 Web 静态文件，校验 ASAR 文件完整性和关键资源 SHA-256。对副本执行版本专属的精确替换，每个锚点必须唯一。无需重新编译 T3，无需后台进程。仅插件源代码和适配器进入 Git。

启动时先读取桌面端的 currentVersion。发现可用更新时仍正常使用。实际版本改变、读取超时或失败时，停止加载旧前端并请求桌面端恢复内置界面。若新版改变了桥接接口，请使用上面的桌面恢复菜单。官方升级后插件可能暂停，需等待匹配该版本的新适配器。

维护新版本时对照 [T3 源代码](https://github.com/pingdotgg/t3code/tree/v0.1.18) 和对应桌面发布包，检查组件、发送流程、设置与桌面桥接行为。新增适配器并更新版本锁、入口和指纹，验证启动、普通发送、手动覆盖、恢复和跨版本回退。请勿仅放宽版本检查。适配代码涉及的 T3 片段遵循 [上游 MIT 许可](adapters/T3-LICENSE)。

## 验证

```sh
python3 -m unittest discover -s tests
node --test tests/*.test.js
python3 t3plugins.py build
```

测试使用合成会话和临时设置目录。只有 JavaScript 测试需要 Node.js 22+。
