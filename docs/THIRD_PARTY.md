# 代码来源与构建边界

- [T3 Code](https://github.com/pingdotgg/t3code/tree/54edf6af83e72fefa86c2977afdd762b9075101c) 为桌面宿主。适配目标和版本指纹见 [versions.json](../versions.json)。保留 [T3 MIT 许可](../adapters/T3-LICENSE)。构建工具只在用户本机读取已安装的前端和上游依赖。不要提交解出的应用、前端副本或任何私有安装快照。
- [Lua Pinpoint 0.6.2](https://github.com/tonewworld/Lua-Pinpoint/tree/2665c20eb819a16be34b5b707431364c02ac3199/src) 提供作者原有的 Lua 解析、模型选择、检索、语义匹配、提示词和缓存实现。对应内容在 [service/pinpoint](../service/pinpoint/)，调整了本机密钥提示与低置信度候选交接。
- Git、ripgrep、Node.js、Python、可选 Codex CLI、Playwright 与浏览器均使用本机安装，不随源码分发。
