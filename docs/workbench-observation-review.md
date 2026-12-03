# 线路观测台 · 综合与延迟审查

[源码改动](https://github.com/suifracti/clash-speedtest/commit/c3ff03a2fed1de23a62ed08b7c2bc903f3861d61)基于已完成虚拟列表优化的 [9c93377](https://github.com/suifracti/clash-speedtest/commit/9c9337793098be7660fb0006a87a20bc5b4fb9dc)。本次审查范围为 Windows Web 的综合和延迟页面。

## 从范围读到一次样本

1. 在综合页选择机场或地区。概况按当前业务统计节点，分开显示已读、未测／未知和尚未读全。点击分段可筛选，清除后回到原范围。
2. 切到延迟，紧凑列表保留最新结论、可核实的前次变化和七天响应率。切到详细视图可横向比较各站。从一行进入阅读器后，业务页签与时间页签可以独立切换。
3. 点历史整轮，将它设为 B。最新值仍在比较区上方。A、B 两列展示同一站点的两个原值，缺测的站点按该轮实际情况显示。
4. 点某个站点，再切换它的历史轮次，读首次与后续样本。只有点「按此轮对照所有站点」才会更新整轮 B。可分别清除单站观察、恢复 A 为最新及清除 B。

## 对照的证据边界

最新一轮未执行、取消、连接被拒绝时，保留该轮状态。手动轮次和持续监测分别标出来源。读监测页签只查看已有状态与保存记录。锁定节点的明细按账户、节点键、身份和配置版本读取。

差值使用同站、同口径的实值。两个样本集的配置、业务来源、方法与版本、实际路径、目标 URL、采样计划及超时均可核对时，才显示带符号的毫秒差。常规 Go 路径快照缺少节点实际连接 IP；这样的记录仍可选作 B 并逐次核对。差值正例可在离线用例中复现。[比较实现](../frontend/src/components/home/observationReading.ts) · [正反例](../frontend/src/__tests__/observation-reading.spec.ts)

## 构建与回归

从提交索引导出独立源码，通过 Vue 类型检查、Vite 生产构建及全部 94 个前端测试文件，共 754 项。跨页排序用例从「详细」入口点击表头，核对屏外节点排序及恢复。另有用例固定历史 A 后核对最新摘要，并覆盖未执行覆盖旧成功、范围筛选后的历史刷新、监测旧配置、筛选外锁定节点及真实轮次导航。

候选入口 `index-edfaNphR.js`，SHA-256 为 `326e0c295c966850047e54557b35a52082318422b78454dbf82e9d18e840be5a`。日用服务在 8999 继续提供之前验收的入口 `index-DB0VQbUI.js`。

## 可以直接核对的界面

下图来自隔离 Web 候选。右侧阅读器固定在同一节点。Cloudflare 的 A 为 54 ms、B 为 77 ms，两次稳定中位相差 −23 ms；同一 B 轮没有 Google 记录，格内显示「该轮未测」。下方展开 Cloudflare 的 6 次样本，可逐个核对。所有公开图片使用独立合成数据。

![深色详细视图，右侧为节点身份、整轮对照和 Cloudflare 的六次样本](workbench-observation/1440-dark-identity-ab-samples.png)

| 窗口宽度 | 浅色 | 深色 |
| --- | --- | --- |
| 1440 px | [范围与列表](workbench-observation/1440-light-overview.png) · [整轮与逐次](workbench-observation/1440-light-identity-ab-samples.png) | [范围与列表](workbench-observation/1440-dark-overview.png) · [整轮与逐次](workbench-observation/1440-dark-identity-ab-samples.png) |
| 1280 px | [范围与列表](workbench-observation/1280-light-overview.png) · [整轮与逐次](workbench-observation/1280-light-identity-ab-samples.png) | [范围与列表](workbench-observation/1280-dark-overview.png) · [整轮与逐次](workbench-observation/1280-dark-identity-ab-samples.png) |
| 640 px | [范围与列表](workbench-observation/640-light-overview.png) · [整轮与逐次](workbench-observation/640-light-identity-ab-samples.png) | [范围与列表](workbench-observation/640-dark-overview.png) · [整轮与逐次](workbench-observation/640-dark-identity-ab-samples.png) |

## Chrome 实测

Windows Chrome 158，100% 缩放，最终候选 25 项浏览器验收全部通过。两个隔离的本地入口实际返回了上文记录的同一份 JS。

| 场景 | 实际结果 |
| --- | --- |
| 真实历史 · 最近 30 天 | 本次只读目录 198 项，默认筛选后有 184 条，与独立磁盘读取一致。选整轮 B，再选另一轮的单站证据，B 与最新四站读数保持。详细视图初始挂载 9 个节点行。此前性能测试时目录 194 项，筛选后为 178 条。 |
| 合成历史 · 500 个节点 | 初始挂载 9 行，按 End、Enter 可打开第 500 条。原整轮与旧式批次记录均能在证据齐全时计算差值。缺实际连接 IP、配置版本不符或超时、目标、采样数变化时显示不可比。 |
| 部分站点与实际时间 | 仅勾选 GitHub，固定 A 到缺 Google 的历史轮并清除 B，最新摘要仍有四站，对照表显示三站。两个站点相隔 5 分钟完成，单站各自显示采样时间，整轮取较晚时刻。 |
| 1440 × 900 | 分别滚到 500、650、800 px，标题、上条、下条、关闭四处共 12 次中心点命中。实点击可导航、关闭，Esc 也能退出阅读器。 |
| 640 × 900 | 浅、深主题的综合页初屏可读到节点名和最新值，套餐栏可以展开。 |

真实历史只用于本地断言。日用服务继续提供原版。负责人审查本切片后，再推广其余页面。
