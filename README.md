![Vesper · 移入写一行，移开藏起草稿](docs/images/vesper.png)

# Vesper

给 Windows 上的 Codex 和 Antigravity 桌面端加一条写作栏。等任务跑完的几分钟里，把鼠标移到对话框下方，接着写上一段。移开鼠标，正文就会隐藏。按下 **Enter**，这一段才会追加到本地 TXT。

| 你在用 | 从哪里打开 | 安装与下载 |
| --- | --- | --- |
| **Codex** | 插件目录 → Vesper → 在聊天中试用 → 打开写作条 | [安装指南](docs/codex.md) · [下载 1.0.1](https://github.com/NightsVesa/Vesper/releases/download/release-2/Vesper-Codex-1.0.1.zip) |
| **Antigravity** | 打开 Vesper 侧栏，在 `cfg` 中管理主窗口写作条 | [安装指南](docs/antigravity.md) · [下载 1.1.1](https://github.com/NightsVesa/Vesper/releases/download/release-2/Vesper-Antigravity-1.1.1.zip) |

**两款插件可以独立安装。** 主窗口写作条依赖本机调试连接。只想试试手感、暂时不打算启用调试的用户，可以直接用 Antigravity 侧栏。

## 写一段试试

1. 找到主输入框下方的细线。鼠标移上去，等看到 `[codex:idle]` 或 `[ag:idle]` 和光标后再输入。
2. 写到一半移开鼠标，或按 `Esc`、切换窗口。输入框立即隐藏，移回来可以接着写。
3. 选好中文候选词后，按 `Enter` 或 `Ctrl+S` 保存。出现 `saved` 后，输入框清空，显示上一段末尾最多 18 个字符。

![Codex 写作条示例。正文出现在任务输入框下方，右侧显示累计字数。](docs/images/codex.png)

右侧计数包含当前草稿，忽略空白，标点计入。写作条里的回车用于保存，只有在上方聊天框输入的内容才应该发给助手。

![Antigravity 写作条示例。空输入框显示上一段的末尾。](docs/images/antigravity.png)

### Antigravity 侧栏

悬停 `tail` 可看最近五段，点击 `txt` 打开文件，`cfg` 可以改路径、切换引导线和段首缩进。侧栏和主窗口共用一份草稿。

![Antigravity 侧栏的写作状态和设置面板](docs/images/sidecar.png)

*图中写作条和侧栏由仓库里的界面代码渲染，使用示例文字和模拟的宿主输入框。*

## 文件与隐私

- 默认正文在 `%USERPROFILE%\Documents\codex-novel.txt`，使用 UTF-8，每次追加一段。两款插件默认共享同一正文配置：Codex 版会优先读取 Antigravity 的 `cfg` 设置（保存路径、引导线、段首缩进，需在 Codex 写作后台重启后生效）；未提交草稿各自保存。
- 草稿和正文都是**本地明文**。隐藏界面不等于加密。若 Documents 由云盘同步，文件也可能被同步。两端同时写同一文件时，请一次只在一端提交。
- 插件在本机处理正文。Codex 的打开、状态和关闭指令走聊天流程，请只在写作条里输入正文。Antigravity 的本机侧栏服务能返回草稿和最近段落，避免在不受信任的共享电脑上使用。
- 主窗口通过 Chrome DevTools Protocol（CDP）定位输入框并挂载界面。调试连接可以控制页面，只在可信电脑上使用，不要对外开放或转发端口。插件不会修改注册表或应用安装包；仅在用户于 Codex 中明确执行「配置 Codex 快捷方式」时，才在当前用户的桌面和开始菜单创建独立入口（可随时通过「恢复默认启动方式」清除）。[Electron 调试参数说明](https://www.electronjs.org/docs/latest/api/command-line-switches#--remote-debugging-portport)

## 兼容性

已在 Windows 11 的 Codex 商店版 `26.1218.6710.0` 与 Antigravity Desktop `2.42.0` 上验证挂载。界面依赖宿主页面结构，升级后可能需要适配。若位置异常或看不到细线，请先按对应安装指南排查。

[Codex 源码](plugins/stealth-novel/) · [Antigravity 源码](antigravity/stealth-novel/) · [发布记录](https://github.com/NightsVesa/Vesper/releases)
