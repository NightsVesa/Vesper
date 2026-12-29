# Vesper for Codex

Windows 商店版 Codex 的本地插件。使用 Codex 的插件目录安装，运行时需要可执行的 `node` 和已开启本机调试的 Codex 窗口。测试使用 Node.js 20.17.0 与 Codex CLI 0.180.0-alpha.5.1。

![写作条位于 Codex 输入框正下方，示例文字由插件实际渲染。](images/codex.png)

## 安装

1. 下载 [Codex 版 ZIP](https://github.com/NightsVesa/Vesper/releases/download/release-2/Vesper-Codex-1.0.1.zip)，解压到长期保留的目录。若已克隆仓库，直接使用仓库根目录。
2. 在包含 `.agents` 和 `plugins` 的目录中打开 PowerShell，执行以下命令。若已有名为 `novel-local` 的本地市场，请先用 `codex plugin marketplace list` 检查来源，避免重复注册。

```powershell
node --version
codex plugin marketplace add .
codex plugin add stealth-novel@novel-local
codex plugin list --marketplace novel-local
```

3. 在插件列表查找 **Vesper**。显示名称是 Vesper，内部标识沿用 `stealth-novel@novel-local`。如果当前聊天没有加载新技能，打开一个新聊天再试。

有关本地市场的机制，见 [OpenAI 插件打包指南](https://developers.openai.com/plugins/build/plugins)。

## 打开写作条

如果当前窗口已有可用的本机调试连接，直接在 Vesper 详情页选择 **在聊天中试用**，发送 `打开写作条`。收到“已挂载”后，把鼠标移到任务输入框下面的细线，看到 `[codex:idle]` 再写正文。

点击 **＋章** 或按 `Ctrl+Shift+Enter` [新建章节](../README.md#新建章节)。输入章名（可留空）后按 `Enter`，写作条会自动编号，把标题追加到同一个 TXT，再恢复草稿。点击 **取消** 可放弃新建。

按 `↑` 回看上一段，按 `↓` 查看下一段或返回草稿。编辑后按 `Enter` 或 `Ctrl+S` 更新原段，按 `Ctrl+↓` 放弃修改并返回草稿。

### 使用快捷方式（1.0.1 起，打开即自动挂载）

在 Vesper 中发送 `配置 Codex 快捷方式`。插件会在 `%LOCALAPPDATA%\CodexNovelPlugin\` 缓存商店版图标并用 Windows 自带的 `.NET` 编译器生成轻量无窗启动器 `VesperCodex.exe`（若系统缺少编译器则自动回退到静默脚本 `launch.vbs`），随后在当前用户的桌面和开始菜单各新建一个 **Codex** 入口。由于图标已本地缓存，后续微软商店自动升级不会导致图标变白；若有同名非本插件入口，插件会停止配置，避免覆盖。

保存工作，完全退出当前应用（包括系统托盘），双击新建的 **Codex**（也支持右键该图标**固定到任务栏**）。该入口会以本机调试端口 19229 启动 Codex 并在窗口就绪后**自动挂载写作条**（与 Antigravity 一致，无需每次进聊天手动发送「打开写作条」）；关闭 Codex 时写作后台也会自动退出。请只在可信设备上使用，不要转发此端口。受 Windows 商店应用沙箱限制，原有任务栏固定项不会自动切换，从新固定项启动后任务栏也可能另行显示运行中的 ChatGPT 图标。

发送 `恢复默认启动方式` 可以移除这两个快捷方式以及本机生成的启动器与缓存图标。插件只清理目标、参数和说明仍匹配的入口。完全退出应用并从原来的图标重新启动，调试端口才会关闭。

### 手动启动（含 1.0.0）

若提示“当前 Codex 没有可用的本机调试连接”，先保存工作并完全退出 Codex，再在可信的 Windows 环境中用下面的命令启动一次。该示例使用商店版的应用执行别名，要求端口未被占用。

```powershell
chatgpt-desktop.exe --remote-debugging-port=19229
```

该参数会开启调试接口。不要向局域网或公网转发端口。控制脚本会核对本机回环监听、进程所属会话和商店包路径，且要求端口号与启动参数一致。普通图标启动的实例可能没有此接口。插件不会自行重启应用。只需使用宿主自带的应用别名，无需另装独立启动器。

| 发送给插件的指令 | 作用 |
| --- | --- |
| 打开写作条 | 启动本地 Node.js 后台，或复用已经运行的实例 |
| 查看写作条状态 | 查看挂载状态，不返回小说内容 |
| 关闭写作条 | 移除插件写作条并退出后台，保留正文和草稿 |
| 配置 Codex 快捷方式 | 创建支持固定到任务栏的自动挂载入口（本地缓存图标） |
| 恢复默认启动方式 | 移除本插件创建的快捷方式与本机启动器 |

如果旧版独立启动器正在运行，请先保存其草稿并移开鼠标。插件接管时会隐藏旧热区，关闭后旧热区可能重新出现。

## 文件

正文默认写入 `%USERPROFILE%\Documents\codex-novel.txt`。如已安装 Antigravity 版，插件会优先读取 `%LOCALAPPDATA%\AntigravityStealthNovel\config.json` 中的 `txtPath`、`autoIndent` 和 `showGuide`（修改后会自动同步生效）；否则回退读取旧版 `%LOCALAPPDATA%\CodexDirectNovel\config.json` 中的 `OutputTxtPath`、`LogPrefix` 和 `AutoIndentParagraph`。仅接受本地盘符开头的绝对 TXT 路径。

草稿保存在 `%LOCALAPPDATA%\CodexNovelPlugin\draft.tmp`。如出现“请核对文件”，先检查最后一段是否已写入，再决定是否重试，避免重复。

## 卸载

先发送 `关闭写作条`。如果配置过快捷方式，发送 `恢复默认启动方式`，再执行 `codex plugin remove stealth-novel@novel-local`。卸载插件不会清除上述正文和草稿。若不再需要调试连接，完全退出后从普通图标启动。
