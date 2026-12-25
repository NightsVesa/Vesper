# Vesper for Antigravity

Windows 版 Antigravity 桌面端的本地侧栏插件，支持在右侧边栏直接使用，也支持在已开启本机调试连接时于主会话输入框下方挂载写作条。

![Antigravity 写作条示例。空输入框显示上一段的末尾。](images/antigravity.png)

## 安装

1. 下载 [Antigravity 版 ZIP](https://github.com/NightsVesa/Vesper/releases/download/release-1/Vesper-Antigravity-1.1.0.zip)。
2. 将压缩包解压到 Antigravity 的全局插件目录 `%USERPROFILE%\.gemini\config\plugins\`，确保目录结构为：

```text
%USERPROFILE%\.gemini\config\plugins\stealth-novel\
├── plugin.json
├── assets\logo.svg
├── sidecars\panel\...
└── skills\stealth-novel\SKILL.md
```

如果已克隆本仓库，也可以直接把仓库中的 `antigravity\stealth-novel` 文件夹复制到 `%USERPROFILE%\.gemini\config\plugins\stealth-novel`。

3. 打开 Antigravity 的插件管理页（Customizations / Plugins），找到 **Vesper**（目录名 `stealth-novel`）并启用；若刚复制目录尚未出现在列表中，刷新界面或重启一次 Antigravity 即可加载常驻 Sidecar。

## 使用侧栏与主窗口写作条

![Antigravity 侧栏的写作状态和设置面板](images/sidecar.png)

- **侧栏直接使用（无需调试端口）**：在 Antigravity 右侧边栏打开 **Vesper**，将鼠标移到面板底部热区即可自动聚焦打字，移开鼠标或按 `Esc` 立即隐藏，按 `Enter` 或 `Ctrl+S` 追加写入本地 TXT。
- **快捷操作**：悬停顶部 `tail` 可临时查看最近五段，点击 `txt` 用默认编辑器打开本地文件，点击 `cfg` 展开设置抽屉。
- **主窗口输入框下方挂载（可选）**：在 `cfg` 中勾选「在主会话输入框下方显示写作条」。该功能仅复用当前 Antigravity 实例已有的本机调试连接，不会修改快捷方式、注册表或安装包；关闭侧栏后主窗口写作条仍会随插件后台保持运行。若提示调试连接不可用，可继续直接使用侧栏面板。

## 文件与配置

- 正文默认写入 `%USERPROFILE%\Documents\codex-novel.txt`（UTF-8，每次回车追加一段），可在 `cfg` 中修改保存路径、日志伪装前缀、引导线显示与段首全角两格缩进。
- 插件配置与未提交草稿保存在 `%LOCALAPPDATA%\AntigravityStealthNovel\`（`config.json` 与 `draft.tmp`），侧栏与主窗口写作条共用同一份草稿与正文。

## 卸载

在 Antigravity 插件管理页中关闭或卸载 **Vesper**，或删除 `%USERPROFILE%\.gemini\config\plugins\stealth-novel` 目录。卸载不会删除 `%USERPROFILE%\Documents\codex-novel.txt` 及配置目录中的草稿文件。
