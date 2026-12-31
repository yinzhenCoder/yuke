# 蹬了么

一款开源的 macOS 和 Windows 桌面工具，专门提醒 Codex 和 Claude Code 的官方额外额度重置。

[官网与下载](https://reset.msfpswlai.cn/) · [在线使用指南](https://reset.msfpswlai.cn/guide/start.html)

![蹬了么应用图标和预告弹窗，余额为模拟数据](docs/previews/brand.png)

[安装与首次使用](preview/guide/start.md) · [重置日志](preview/guide/history.md) · [部署与更新](deploy/README.md) · [MIT 许可证](LICENSE)

点菜单栏或托盘的 **使用说明** 可离线阅读 VitePress 图文指南，查看不同提醒和悬浮状态。指南中可以搜索中文关键词，点击正文里的图片查看大图。

「蹬了么」平时留在 macOS 菜单栏或 Windows 托盘。监测到新的官方额外重置公告时，发送一条桌面系统通知并弹出置顶窗口。监听不调用模型，也不会自动创建对话、生成消息、领取或使用重置卡。

## 使用

[查看生效弹窗和悬浮倒计时](docs/previews/notification.png)

1. 官网默认提供轻量版。请先退出原版再解压。Apple 芯片 Mac 打开「蹬了么轻量版.app」，Windows x64 保留完整文件夹，运行「蹬了么轻量版.exe」。详见[安装与切换](preview/guide/start.md)。
2. 打开菜单栏或托盘里的「蹬了么」，选「查额度重置」。首页展示最近核实过的公告，右上角的时钟图标和托盘的「重置日志」都能打开历史。日志按北京时间排列，可以点击线索来源和「原帖」。
3. 「设置 → 提醒」可预览弹窗，调整颜色阈值、提示音、额度记录、登录自启和 Claude Code 监听。预览不发系统通知，也不写入日志。系统横幅取决于系统通知权限，弹窗独立显示。登录自启默认关闭，退出应用或电脑关机时无法监听。
4. 点击已读只处理弹窗，不改变公告状态。有明确截止时间时，点「已读，保留倒计时」缩成可拖动的悬浮条。倒计时只显示非零单位，如 1 天 2 小时、2 小时 5 分、9 分。剩余时间向上取整到分钟，默认在预告时间段剩余 20% 和 5% 时变橙、变红。变色、个人周期刷新、倒计时归零都不会触发通知。
5. 收到官方确认后，旧倒计时结束，确认弹窗单独提醒一次。点“保留悬浮”可在桌面留下确认时间和余额快照，点 × 收回。也可以直接收回托盘。没有明确时间的预告会显示时间待定。每个账号是否到账请看 [Codex 用量页](https://chatgpt.com/codex/settings/usage)。

## 一次性对话预设

「设置 → 对话预设」中分别勾选模型、思考等级、速度，按当前账号的模型列表选择，保存后默认不启用。收到提醒时，点选「仅本次用预设」再点「预设新对话」。再点一次可以取消。发起会话、收起窗口或出现新提醒时会取消选中，下一次需要重新勾选。也可关闭「显示一次性预设按钮」。

普通新对话使用 codex://threads/new 打开支持该链接的桌面端。预设新对话通过独立的 Codex CLI 终端会话传入勾选项，沿用本机未覆盖的设置，不修改全局配置。需安装支持这些参数的 Codex，并登录对应账号。默认工作目录是「蹬了么」本地数据目录中的 Chats，也可自行指定。关闭预设不改变已启动的会话。

## 日志和余额

按轮次分组显示预告和后续结果。只有预告时，卡片保留预计时间和“等待官方确认”的位置，收到已核实的生效或发卡原帖才更新。到点不会自动标记为已生效。没有匹配预告的结果单独显示。按产品、原帖时间及类型匹配相近公告，具体规则见[日志说明](preview/guide/history.md)。

开启「记录提醒时和重置前的额度」后，Codex 弹窗显示时读取本机 Codex 的可用额度窗口，保留当时的剩余百分比与采集时间。预告后约每 5 分钟读取一次，截止前最后一分钟尝试加采，也可以点余额手动刷新。没有明确截止时间时，最多采集到发布后 24 小时。平时不自动读个人额度。

「重置前末次」采用预告截止、推送开始和官方确认三者中最早时间之前的最后一次有效读数。若最长周期的余额提前回升，会停止采集并保留回升前的数据。实际到账可能更早。休眠、网络问题、登录状态和公告延迟都会影响记录，未采集的历史余额无法补填。只有生效公告而没有预告时，无法追溯重置前的余额。

余额和设置在本机用户数据目录的 state.json 中保存。若本机 Codex 返回账号 ID，日志使用其摘要区分同一预告期间的账号。没有返回标识时无法辨认切号。「蹬了么」不把余额、模型配置或个人对话发给公告站。可在「设置 → 提醒」关闭后续记录。

## 公告来源

- [WhenReset 最新接口](https://whenreset.app/api/v1/latest.json) 每 5 分钟检查一次，使用最新事件和明确预告。[接口说明](https://whenreset.app/api/)中注明早期历史来源为 [codex-resets.com](https://codex-resets.com/) 和 [claude-resets.com](https://claude-resets.com/)。
- [QuotaWire RSS](https://quotawire.com/feed.xml) 和 [Codex Resets](https://codex-resets.com/resets.json) 每 5 分钟检查 Codex 线索。三个来源独立工作，按原帖 ID 合并。Claude Code 是可选项，使用 WhenReset。
- 发现候选后，使用 X 的公开嵌入接口核对原帖 ID、作者及正文。Codex 只接受 @thsottiaux 和 @OpenAIDevs，Claude Code 只接受 @ClaudeDevs。X 正文截断时交叉核对作者、ID、原帖开头、完整存档和独立摘录，仅据此补发能交叉验证的预告。通过本地英文规则区分预告、推送中、已生效和手动卡，历史概率、模糊暗示不会提醒。只有可以从原帖解析日期和明确时区时才倒计时。原帖访问失败会重试。上游未收录、X 无法访问或表述超出识别规则时可能延迟或漏报。
- 首次启动从可见线索中核对近期约 30 天的公告，不补发已过去的消息。尚未到期或发布不满 24 小时且时间待定的有效预告会提醒。之后保留最近 100 条已核实记录，无法覆盖站外或订阅中已消失的全部历史。弹窗呈现后按原帖 ID 去重，重启会恢复待确认弹窗。

## 示例与开发

[查看公开公告示例](docs/live-log.png)。12 月 19 日的预告和 12 月 20 日的确认均由 [QuotaWire](https://quotawire.com/feed.xml) 提供线索。核对 [Tibo 的预告](https://x.com/thsottiaux/status/2134162240869916889) 和 [确认原帖](https://x.com/thsottiaux/status/2134413765903069224) 后，日志分别记录北京时间 12 月 20 日 08:00 前的预告和 06:21 发布的确认。旧公告不会附上个人余额。

下列截图来自隔离测试，时间按 12 月 19 日至 20 日公告回放，余额为模拟值。

[预告弹窗](docs/alert.png) · [悬浮条](docs/confirmed.png) · [生效确认](docs/delivered.png) · [重置日志](docs/log.png) · [对话预设](docs/preset.png) · [单次开启](docs/armed.png)

推荐使用 Node.js 22 或更新版本和 npm。依次运行下列命令。桌面测试需要图形环境，使用隔离数据目录、模拟网络、模拟账号与模拟启动器。

```sh
npm ci
npm --prefix preview ci
npm test
npm run test:ui
npm run docs:build
npm run test:guide
npm run package
```

使用 npm start 从源码启动 Electron 原版。原版打包脚本在 macOS 默认构建 Apple 芯片 Mac 和 Windows x64 两个压缩包，在 Windows 默认构建 Windows x64。可运行 npm run package -- mac 或 npm run package -- win 单独构建。产物在 dist 目录。

VitePress 说明站源文件在 [preview](preview/index.md)。运行 npm run docs:serve 从本机预览构建产物。桌面打包时自动构建并包含帮助页面，应用内离线阅读不需要单独运行服务器。用 --guide 参数启动应用可同时打开指南。

## 构建轻量版

轻量版使用 Tauri 和系统网页组件。它和常规版共用提醒逻辑、桌面界面及离线说明，构建产物单独放在 `dist/lite/`。官网默认提供轻量版，并保留原版 1.2.2 的下载链接。

- Apple 芯片 Mac 使用系统 WebKit，要求 macOS 13.3 或更新版本。解压后打开「蹬了么轻量版.app」。本地临时签名，未经 Apple 公证。
- Windows x64 需要 [Microsoft Edge WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。解压整个文件夹后运行「蹬了么轻量版.exe」，保留同目录的 DLL 文件。程序未签名。
- 切换前请先从托盘退出常规版，避免收到两份提醒。首次打开会复制常规版的设置和重置日志，以后分别保存。旧版的登录自启不会被修改。轻量版的自启初始关闭，若要长期切换请在旧版中关闭自启。
- 轻量版数据目录名为 `app.yuke.quota.lite`，位于 macOS 的 `~/Library/Application Support` 或 Windows 的 `%APPDATA%` 下。切回常规版时，轻量版新增的日志不会自动合并。

构建需要 Node.js、Rust（Mac 打包还需要 Python 3）和相应平台的 [Tauri 开发环境](https://v2.tauri.app/start/prerequisites/)。在 Apple 芯片 Mac 或 Windows x64（MSVC）上，运行下列命令生成当前系统的 ZIP 和 SHA-256 校验文件。

```sh
npm --prefix preview ci
npm run package:lite
cargo test --release --locked --manifest-path lite/Cargo.toml
```

用 `--lite-smoke` 启动轻量版可在内存里回放预告、余额变化、重置生效及悬浮条。该测试不访问公告站、读取个人账号或发送真实通知。正常退出码为 0。
