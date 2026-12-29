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

### 新建章节

在写作条或侧栏点击 **＋章**，也可以按 `Ctrl+Shift+Enter`。输入章名后按 `Enter` 或 `Ctrl+S`，标题会单独一行写在当前 TXT 末尾，不加段首缩进。新建后会回到原来的草稿和光标位置。

- 只输入「归途」会自动编号，例如上一章是「第十二章 夜航」，这次就写入「第13章 归途」。没有章号时从第1章开始，章名留空只写章号。
- 想自己指定章号，可以直接输入「第十五章 归途」。章号和章名之间留一个空格。
- 点击 **取消** 或按 `Ctrl+↓` 返回草稿，按 `Esc` 取消并隐藏。移开鼠标会暂时隐藏章名，重载插件前请先保存。
- 章号和章名都计入今日和累计字数。若提示内容已变，先复制章名，取消后重新建章。若提示核对文件，先确认 TXT 末尾是否已有标题，避免重复写入。

### 回看和修改正文

在写作条或侧栏按 `↑` 回看上一段，按 `↓` 查看下一段。越过最后一段后，回到原来的草稿和光标位置。中文选词期间，方向键仍由输入法处理。

看到 `[回看 -N]` 时可以直接改字。显示 `[修改* -N]` 后，按 `Enter` 或 `Ctrl+S` 更新原段并返回草稿，按 `Ctrl+↓` 放弃修改并返回。未改动时按保存键只返回草稿。移开鼠标或按 `Esc` 会隐藏未保存的修改，关闭窗口或重载插件前请先保存。

如果提示正文已变化，先复制修改后的文字，再按 `Ctrl+↓` 返回草稿，重新回看最新正文。

![Codex 写作条示例。正文出现在任务输入框下方，右侧显示累计字数。](docs/images/codex.png)

写作条和 Antigravity 侧栏显示 **今日** 和 **累计** 字数。两项都忽略空白，标点计入。侧栏较窄时，字数移到输入框上方。主窗口写作条宽度不超过 300 像素时隐藏字数，给正文留出空间。

- **今日** 统计当天通过新版 Vesper 追加到当前 TXT 的字数，按本机时间在午夜清零。两端写入同一路径时合并计算。跨夜草稿算在保存当天，修改旧段落、外部编辑和启用新版前的写入不计入今日字数。
- **累计** 包含 TXT 全文和当前草稿，随输入实时更新。保存后不会重复计数。

写作条里的回车用于保存，只有在上方聊天框输入的内容才应该发给助手。

![Antigravity 写作条示例。空输入框显示上一段的末尾。](docs/images/antigravity.png)

### Antigravity 侧栏

悬停 `tail` 可看最近五段，点击 `txt` 打开文件，`cfg` 可以改路径、切换引导线和段首缩进。侧栏和主窗口共用一份草稿。

![Antigravity 侧栏的写作状态和设置面板](docs/images/sidecar.png)

*图中写作条和侧栏由仓库里的界面代码渲染，使用示例文字和模拟的宿主输入框。*

## 文件与隐私

- 默认正文在 `%USERPROFILE%\Documents\codex-novel.txt`，使用 UTF-8。保存草稿会追加一段，回看时保存修改会更新选中的段落。两款插件默认共享同一正文配置。Codex 版会优先读取 Antigravity 的 `cfg` 设置（保存路径、引导线、段首缩进，修改后自动同步生效），未提交草稿各自保存。
- 两端分别在 `%LOCALAPPDATA%\CodexNovelPlugin\daily.json` 和 `%LOCALAPPDATA%\AntigravityStealthNovel\daily.json` 中记录最近写作日期、TXT 路径和当日字数，不记录正文。
- 草稿和正文都是**本地明文**。隐藏界面不等于加密。若 Documents 由云盘同步，文件也可能被同步。两端同时写同一文件时，请一次只在一端提交。
- 插件在本机处理正文。Codex 的打开、状态和关闭指令走聊天流程，请只在写作条里输入正文。Antigravity 的本机侧栏服务能读取草稿、分页读取正文和修改段落，避免在不受信任的共享电脑上使用。
- 主窗口通过 Chrome DevTools Protocol（CDP）定位输入框并挂载界面。调试连接可以控制页面，只在可信电脑上使用，不要对外开放或转发端口。插件不会修改注册表或应用安装包；仅在用户于 Codex 中明确执行「配置 Codex 快捷方式」时，才在当前用户的桌面和开始菜单创建独立入口（可随时通过「恢复默认启动方式」清除）。[Electron 调试参数说明](https://www.electronjs.org/docs/latest/api/command-line-switches#--remote-debugging-portport)

## 兼容性

已在 Windows 11 的 Codex 商店版 `26.1218.6710.0` 与 Antigravity Desktop `2.42.0` 上验证挂载。界面依赖宿主页面结构，升级后可能需要适配。若位置异常或看不到细线，请先按对应安装指南排查。

[Codex 源码](plugins/stealth-novel/) · [Antigravity 源码](antigravity/stealth-novel/) · [发布记录](https://github.com/NightsVesa/Vesper/releases)
