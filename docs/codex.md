# Vesper for Codex

Windows 商店版 Codex 的本地插件。使用 Codex 的插件目录安装，运行时需要可执行的 `node` 和已开启本机调试的 Codex 窗口。测试使用 Node.js 20.17.0 与 Codex CLI 0.180.0-alpha.5.1。

![写作条位于 Codex 输入框正下方，示例文字由插件实际渲染。](images/codex.png)

## 安装

1. 下载 [Codex 版 ZIP](https://github.com/NightsVesa/Vesper/releases/download/release-1/Vesper-Codex-1.0.0.zip)，解压到长期保留的目录。若已克隆仓库，直接使用仓库根目录。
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

如果旧版独立启动器正在运行，请先保存其草稿并移开鼠标。插件接管时会隐藏旧热区，关闭后旧热区可能重新出现。

## 文件

正文默认写入 `%USERPROFILE%\Documents\codex-novel.txt`。如有旧版 `%LOCALAPPDATA%\CodexDirectNovel\config.json`，插件读取其中的 `OutputTxtPath`、`LogPrefix` 和 `AutoIndentParagraph`。仅接受本地盘符开头的绝对 TXT 路径。

草稿保存在 `%LOCALAPPDATA%\CodexNovelPlugin\draft.tmp`。如出现“请核对文件”，先检查最后一段是否已写入，再决定是否重试，避免重复。

## 卸载

先发送 `关闭写作条`，再执行 `codex plugin remove stealth-novel@novel-local`。卸载插件不会清除上述正文和草稿。若不再需要调试连接，完全退出后从普通图标启动。
