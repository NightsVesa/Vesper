---
name: novel-strip
description: 打开、关闭或查看 Windows 版 Codex 输入框下方的 Vesper 写作条。用户明确使用本插件或要求控制写作条时使用。
---

用户选择本插件试用或要求打开写作条时，运行本技能目录下的 `control.mjs open`。查询用 `status`，关闭用 `close`。在 PowerShell 中用 `node "<本 SKILL.md 所在目录的绝对路径>\control.mjs" open`，将目录替换为实际路径。使用本机已有的 Node.js。脚本会自行启动或复用本次 Codex 会话的写作后台。

按脚本返回的实际状态简短回答。打开成功后说明在对话框下方细线上悬停，Enter 或 Ctrl+S 保存，移出或 Esc 隐藏。无需读取小说、草稿或聊天内容。不要调用旧版启动器。

若本机调试连接不可用，说明普通启动可能未启用该连接。不要直接关闭或重启用户的 Codex，不要修改快捷方式。
