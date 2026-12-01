# 多样本服务检测证据

## 口径与接续

工作台原来把业务结论摇摆、多出口变化和单次地区拒绝压成近似标签，队列又用代理建连次数描述服务采样。现在依次区分**业务通过与拒绝、独立出口观察、实际采样次数、代理建连次数**。每个服务的实际采样与整个节点的历次服务记录不是同一个序列。

- 配置弹窗选中 Antigravity 可直接改为 1 / 4 / 8 次，也可在底部选 2 次。出口漂移入口设置为 4 次，没有出口探针时补选 Cloudflare trace，保留其他项目，不自动开始。原计划冻结和 4 次以上的 30 秒预算未改。
- 多样本结果继续通过现有 `result_json.details` 保存。字符串 map 中的 `sample_records` 是 JSON 数组，`observed_regions` 是按首次观察去重的 JSON 地区数组。只保存实际发起的样本，不给未启动的采样编造结论。旧汇总及规则快照原样兼容，无需迁移 SQLite。
- Antigravity 的 Google 地区只来自 `fetchUserInfo`。并行 CF trace 的国家、机房与 IP 独立保存，不能说明 Google 看见了哪个 IP。地区提前阻断时记录地区接口自身的响应时间和 HTTP 状态，生成响应的聚合不混入地区接口耗时。
- 发现两种有效地区才记地区漂移。至少两份相同有效地区且无不同记录才记未见漂移，证据不足为未知。业务摇摆和 CF 观察到的 IP 漂移可同时成立，分别显示。
- 检查器的「历次记录」按原节点账户、身份、配置及所选服务关联。显式打开某服务时，选择器与走势图同步切换，清掉上一项的轮次详情。未勾选或已下线的服务仍可查看已有证据，基础 HTTP 监测保持独立。不覆盖最新结果，没有逐次字段的旧轮次只显示已保存汇总。
- 工作台胶囊离开时不能直接关闭解锁卡片。它由触发元素和 Teleport 卡片共同管理移出，允许跨过间隙和在卡片内滚动。保留「无法判断」等异常的已存原因，不用次数汇总替代原因。指到或点击已执行的 `#N` 查看该样本；Tab 到胶囊后可按 ↓ 进入卡片，Esc 关闭并还原焦点。点击胶囊仍打开完整已存报告。非解锁图表提示的交互不变。

## 实现文件

| 范围 | 文件 |
|---|---|
| 后端与取证回归 | [checker.go](../core/publicservice/checker.go)、[antigravity.go](../core/publicservice/antigravity.go)、[sample_record.go](../core/publicservice/sample_record.go)、[sample_record_test.go](../core/publicservice/sample_record_test.go)、[antigravity_test.go](../core/publicservice/antigravity_test.go)、[SQLite 回读用例](../application/workbench_public_service_test.go) |
| 共享展示与入口 | [serviceDrift.ts](../frontend/src/serviceDrift.ts)、[unlock.ts](../frontend/src/unlock.ts)、[exitLanding.ts](../frontend/src/exitLanding.ts)、[TestPlanModal.vue](../frontend/src/components/TestPlanModal.vue)、[ServiceSampleStrip.vue](../frontend/src/components/ServiceSampleStrip.vue)、[ServiceSamplingEvidence.vue](../frontend/src/components/ServiceSamplingEvidence.vue) |
| 工作台与节点详情 | [HomeWorkbench.vue](../frontend/src/components/home/HomeWorkbench.vue)、[chartTip.ts](../frontend/src/chartTip.ts)、[GlobalChartTip.vue](../frontend/src/components/GlobalChartTip.vue)、[NodeInspector.vue](../frontend/src/components/home/NodeInspector.vue)、[UnlockInspector.vue](../frontend/src/components/home/UnlockInspector.vue)、[NodeExitSummary.vue](../frontend/src/components/NodeExitSummary.vue)、[RecordedBars.vue](../frontend/src/components/RecordedBars.vue)、[shell.css](../frontend/src/design/shell.css) |
| 队列与报告 | [QueueModal.vue](../frontend/src/components/QueueModal.vue)、[MeasurementRoundModal.vue](../frontend/src/components/MeasurementRoundModal.vue)、[MeasurementResults.vue](../frontend/src/components/MeasurementResults.vue) |
| 前端回归 | [service-drift.spec.ts](../frontend/src/__tests__/service-drift.spec.ts)、[plan-queue-interactions.spec.ts](../frontend/src/__tests__/plan-queue-interactions.spec.ts)、[manual-round-report.spec.ts](../frontend/src/__tests__/manual-round-report.spec.ts)、[unlock.spec.ts](../frontend/src/__tests__/unlock.spec.ts) |

## 验证边界

2026-12-01 源码验证：四个 Go 包 465 个顶层用例通过，其中包含限流提前收尾后的临时 SQLite 回读。前端相关回归 7 文件 / 94 项、全量 91 文件 / 691 项、`vue-tsc -b && vite build` 均通过。用合成数据在 Chromium 核对 640 / 1280 px × 浅／暗主题，覆盖工作台胶囊和悬浮证据、配置快捷入口、检查器逐次采样与历史切换，无页面横向溢出。

首次实现使用本地单测、临时 SQLite 与合成浏览器数据，保留原有报告和布局改动。未做真实代理探测、模型调用或发布。

12-01 悬浮卡回归：旧版用 Chrome 真实鼠标路径复现移入后关闭；两种工作台视图的 DOM 用例先失败后通过。前端定向 60 项通过，最后 3 项悬浮子集复跑与生产构建通过。新版 Windows 本地 Web `127.0.0.1:8999` 读回原数据根、schema 12，校验二进制嵌入的入口 JS 与构建文件 SHA256 一致。Chrome 用已有记录在 1280px 浅色及 640px 暗色核对鼠标移入、查看第二次超时、移出及方向键/Tab/Esc；无新检测、模型调用、SQLite 迁移或发布。保留直接回退包 `build/bin/clash-speedtest-web-next.prev-20261201-drift.exe`。

12-01 同步前验收：从待提交索引独立检出，排除本地原有的延迟报告、队列分站提示和表头外观差异。前端全量 91 文件 / 693 项、`vue-tsc -b && vite build` 通过；`core/publicservice`、`core/history`、`application`、`adapter/web` 的 `go vet` 与 `go test -count=1` 均通过。只验证待同步源码，未替换本地运行包。

12-02 补测：筛选移除触发节点后不会残留解锁气泡，普通探针在响应头前超时仍保存原编号、超时原因和空 HTTP 状态。两条 DOM 路径和两组 Go 夹具先失败再通过。Linux Actions 的旧 [EPIPE](https://github.com/suifracti/clash-speedtest/actions/runs/46665761269/job/142707124404) 用 Node 20.20.2 复现为 worker 拒绝 `--localstorage-file`；能力校验后 Node 20 两 worker 全量 693 项，最终 Node 20 类型检查和生产构建、Node 26 受影响 48 项通过。本轮无需启动新业务检测。

12-02 输入交接回归：鼠标移出时，带焦点的样本按钮曾连同证据卡消失。总览与服务页的两条 DOM 路径先失败再通过；自动收起现在同时检查焦点和鼠标，两者都离开才关闭。Node 20 定向 33 项、类型检查通过；Chrome 1127px／640px 合成数据实走鼠标、键盘、交替离开与 Esc 后焦点回到触发按钮，未发实网请求。

12-02 历史入口回归：切换服务时，标题已换但走势会停在上一项。覆盖已选、未选、已下线及存在基础 HTTP 监测四种合成路径，先复现后修复。Node 20 定向 80 项与类型检查通过，Chrome 1127px／640px 实走标题、选择器、走势图及两项服务的逐次原因，未发实网请求。

本机 `go vet ./...` 会扫描 Git 忽略的现场输出目录。若其中两份不同包名的辅助 `.go` 复刻文件并存，通过 Go overlay 只隐去这两份现场副本，再校验完整源码范围。不要为了执行 vet 覆写或删除现场文件。
