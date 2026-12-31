# 公告来源与隐私

「蹬了么」使用三个公开渠道发现线索，再通过 X 的公开嵌入接口核对原帖 ID、作者和正文。只有识别为官方额外重置预告、推送进展、确认或发卡公告的消息才会触发提醒。

## 检查频率

| 公开来源 | 默认检查间隔 | 关注内容 |
| --- | --- | --- |
| [WhenReset 最新接口](https://whenreset.app/api/v1/latest.json) | 5 分钟 | Codex，以及可选的 Claude Code 最新事件和明确预告 |
| [QuotaWire 订阅](https://quotawire.com/feed.xml) | 5 分钟 | Codex 额外重置线索与原帖摘录 |
| [Codex Resets](https://codex-resets.com/resets.json) | 5 分钟 | 预告和公告存档，排除推测的到账记录 |
| 官方 X 原帖 | 出现新线索时 | 核实发布者和消息内容 |

点主窗口底部的检查时间或进入 **设置 → 数据来源**，可查看各站上次成功的时间及近期尚未识别的原帖。手动点“查额度重置”也遵守检查间隔。

<Shot name="sources" caption="来源检查时间和核实状态。单个来源不可用时，其他来源仍可继续检查。" />

Codex 关注 [@thsottiaux](https://x.com/thsottiaux) 和 [@OpenAIDevs](https://x.com/OpenAIDevs)。Claude Code 关注 [@ClaudeDevs](https://x.com/ClaudeDevs)。「蹬了么」不持续扫描 X 账号的全部内容。聚合站未收录、无法访问原帖或本地规则没能识别特定措辞时，可能延迟或漏报。

X 的嵌入接口有时只返回长帖开头。此时应用会比对 X 的作者、原帖 ID、正文开头和 Codex Resets 的存档，并要求 QuotaWire 的摘录与存档结尾一致。完整存档和摘录都能识别为预告才会提醒，标注“交叉核对”。来源缺失、内容不符或暂时无法读取时保留待核对记录。聚合站给出的日期不会自动变成倒计时。

同一原帖在弹窗成功显示后去重。一轮里的预告和结果可各提醒一次。个人的 5 小时或每周周期、历史推算、网友反馈和余额变化都不会触发公告提醒。

## 一轮真实案例

本机从 QuotaWire 获取了两条线索。核对 [12 月 19 日预告](https://x.com/thsottiaux/status/2134162240869916889) 后，显示预计北京时间 12 月 20 日 08:00 前重置。随后 [12 月 20 日 06:21 发布的确认](https://x.com/thsottiaux/status/2134413765903069224) 让同一轮显示为“已生效”。两条时间和原帖都保留在日志里。

[WhenReset 的来源说明](https://whenreset.app/api/)注明，早期历史档案来自 [codex-resets.com](https://codex-resets.com/) 和 [claude-resets.com](https://claude-resets.com/)。

## 为什么有的预告没有倒计时

[12 月 30 日的推送进展](https://x.com/thsottiaux/status/2138086935554113935)给出了预计完成上限。到点仍需等官方明确宣布完成。[12 月 31 日的长帖](https://x.com/thsottiaux/status/2138488687654748540)提到下一轮，只说“明天”。这一轮显示“已预告，时间待定”。用量页显示的是个人账户余额，两者分开记录。

## 数据保存在哪里

「蹬了么」把设置、原帖、通知去重标记和已采集的额度保存在本机的 state.json 文件中。轻量版在 macOS 使用 `~/Library/Application Support/app.yuke.quota.lite/`，在 Windows 使用 `%APPDATA%\app.yuke.quota.lite\`。首次启动时从「蹬了么」「重置了没」或「余刻」的原版目录复制已有记录，此后独立保存。若 Codex 提供账户 ID，「蹬了么」会保存其摘要来区分账号。若未提供，则无法识别切号。

「蹬了么」不把个人余额、模型配置或聊天内容发给公告站。自动检查不调用模型。个人额度通过本机已登录的 Codex 读取，平时不会自动读取。可在 **设置 → 提醒** 关闭后续记录。手动点击余额仍可查询当次读数。
