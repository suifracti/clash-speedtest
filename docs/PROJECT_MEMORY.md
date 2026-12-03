# CST｜项目记忆

开工与全周期规则见 [AGENTS](../AGENTS.md)。范围在 [路线](roadmap-round3.md)，已交付证据在 [进度](backend-round3-progress.md)，版本和能力保留沿用 [version-consistency](version-consistency.md)，不复制新的当前待办表。

## 场景索引

先读此索引，再读命中的条目正文与实际实现；索引只帮助定位，不替代原因和证据。无匹配时再查项目任务源、相关差异和历史，不能因此断言以前没做过。

| 用户说法或本次触及范围 | 到哪里找 |
|---|---|
| 打了新包仍是旧功能；改构建/包装入口 | L-001；scripts/build-mac-candidate.sh |
| 迁移/合并后功能丢了、换工作树或执行者 | L-002；docs/version-consistency.md |
| 用量不完整、检测失败、取消/保存、历史身份 | L-003；docs/backend-round3-progress.md |
| 切换机场后体检变空或显示上个机场的数据 | L-003；frontend/src/components/AirportReport.vue |
| 下载只有短文本、速度口径/稳态均值/峰值/自适应稳速 v5/队列实时字节、超时、备用源限流与旧测速结果 | L-004；core/speedtester/download_stream.go；core/speedtester/download_stability.go；application/workbench_download.go；frontend/src/domain.ts；frontend/src/components/QueueModal.vue |
| Clash Verge 更新订阅后不想重填链接；关联已有账户 | L-005；application/verge_subscriptions.go |
| 某解锁服务只想测指定地区或排除指定地区；Antigravity 批量风险与连接耗时 | L-006；frontend/src/unlock.ts；core/autopick/autopick.go；frontend/src/components/QueueModal.vue |
| 手动刷新被 30 分钟冷却拦住；订阅代理/直连/物理重试原因、换链接后今日与 14 天用量断掉 | L-007；application/subscription_refresh.go；application/subscription_usage.go；core/subscriptionusage/continuity.go |
| 延迟大批量卡顿或分段；工作台/检查器/报告结论不一致；订阅更新后同名节点 7 天指标丢失、旧批次超过 30 条漏历史；双栈回退后一直走 IPv6 | L-008；core/history/latency_scopes.go；core/history/latency_batch_progress.go；frontend/src/latencyHistory.ts；frontend/src/latencyReport.ts；core/speedtester/physical_family_darwin.go |
| Windows 启动报 build tags 或 WebView2 句柄错误；Node 26 跑前端测试报 localStorage；新数据目录显示本地服务未连接 | L-009；frontend/src/workspace.ts；scripts/prepare-legacy-assets.mjs |
| SQLite 外键/busy_timeout 在连接池失效；Windows 盘符 URI 报错；v11 升级备份与历史清理中断 | L-010；core/history/db.go；core/history/sqlite_uri.go；core/history/upgrade_backup.go；cmd/history-orphans/main.go |
| 同配置 YAML 别名节点在延迟批次被跳过；VLESS pcs/vcn 特殊 TLS 导出失真；推荐/体检漏读旧 revision | L-011；core/speedtester/speedtester.go；core/speedtester/vless_tls.go；application/export.go；frontend/src/nodeQuality.ts |
| 持续监测抢占预算、暂停时无法手动触发、Mac 监测未绕开 TUN；本机通知重复告警或授权失败 | L-012；core/monitor/；core/speedtester/；application/local_notifications.go |
| Netflix DoH 超时吞掉结论、YouTube 误判送中（pagead）、Gemini/Spotify 机房限制、Disney+ 握手 EOF、Gemini/TikTok/U-NEXT/DMM/Prime Video/ABEMA DoH 修复；出口 IP 类型 | L-013；core/publicservice/probes.go；core/publicservice/unlock_ai.go；core/publicservice/unlock_regions.go；core/publicservice/target_ipv4.go；core/publicservice/checker.go；frontend/src/ipKind.ts |
| 自动精选端口被占后 Verge 订阅失效、运行期改设置被覆盖或报告丢用途；入口超 100 地址丢国家；Clash/Verge 本机对照与报告导图 | L-014；application/auto_pick.go；application/auto_pick_subscription.go；core/entry/lookup.go；application/clash_comparison.go；frontend/src/components/LatencyReportImage.vue |
| Windows Clash Verge 命名管道、同名节点换端口变更抵消、地区首选次选与非 Darwin 场景推荐 | L-015；adapter/controller/mihomo/dial_windows.go；core/profiles/node_changes.go；frontend/src/recommendations.ts；frontend/src/components/RecommendationView.vue |
| 延迟 Keep-Alive 复用失效、Windows TUN Fake-IP DNS 拖慢物理出口、测量轮次并发锁竞争 | L-016；core/speedtester/speedtester.go；core/speedtester/physical_entry_other.go；core/history/measurement_round.go |
| UI 像 AI 通用模板、只换皮、重构漏功能；每个功能块开工前要读记忆 | L-017；docs/ui-rebuild-20261118.md；Obsidian 项目 UI 研究与 Decisions |
| 表头排序、延迟样本口径 | L-018；frontend/src/columnSort.ts；frontend/src/components/LatencyReport.vue |
| 解锁「待确认」/气泡移入即关、同轮第 N 次与历次记录、Google/CF 出口漂移 | L-019；[多样本证据](service-drift-evidence.md)；chartTip.ts / sample_record.go |


## 默认自动执行：不等用户提醒

继承 Vault 根规则。先读索引和命中条目，再核当前进度与实际代码。关键信息同步到主源与 Vault，同一次工作不重复落盘。

## L-018 表头只按正序，再点恢复

适用：工作台列排序、检测进度结果、延迟报告里的中位和轮次对比。

表头第一次按可见指标正序，第二次恢复基础顺序。数值升序、名称自然排序、时间从早到晚，未测置后。工作台先排已读值再补读当前筛选范围，避免等全量时表头亮了却不重排；没有读数或全部同值给出原因。综合延迟用可见中位值，出口 IP 用显示地址。四站总览不当成单站结论。

## L-001 包装成功不等于核心已更新

适用：Mac 构建、换包、用户称新功能丢失或行为仍旧。

原 AGENTS 已记录：曾手工构建前端、漏掉 go build，却把上一包的 core 再包装。这是已知历史教训，不是对当前 App 的故障诊断。

做法：真实候选统一 `scripts/build-mac-candidate.sh`，前端 → macOS 12 production core → 包装，任何一步失败停止；包装脚本单独只处理已有 core。核实际内嵌提交和产物身份，不给未知二进制猜填 SHA。文档更新不打包。

验证边界：构建脚本成功、manifest 静态检查、实际启动与用户体验分别报告；`candidate_audit.py` 不证明业务运行。需要检查已有源码/脚本时回到实际版本，本次只读了约定，未重新打包。

## L-002 代码已合并，不证明旧成果与用户运行版齐全

适用：换工作树、合并分支、迁移版本、换执行者。

原入口记录过 IPOK 后端、VLESS pcs/vcn、Mac 系统代理识别曾漏带并于 2026-10-13 做了迁回/离线核对。该历史报告不能升级为今天所有能力通过，也不能只统计合并 PR 判定无遗漏。

下次核对：远端、工作树/dirty、实际构建和用户运行版分别识别；按既有能力与版本对照检查真正受影响的入口、接线和行为。保留未提交资产，不用 reset 或旧包覆盖未知现场。已有分支成果比较真实内容，不凭 commit 独有就重建功能。

## L-003 部分数据与服务失败不能强行归因

HTTP 可达不等于业务通过。计数缺失保留 null/partial，检测执行、判据和保存状态分别展示。机场、节点、配置和轮次请求要冻结身份；异步读取按 generation 防止旧结果回写，切换范围清旧数据显示。仅保存失败不盖掉已经得到的业务结果；保留重试保存。计划准备期间锁参数，取消/换计划使旧准备失效，启动前再核完整 identity/revision。上一条服务记录除规则外匹配已记录的实际网络路径；缺失或无效旧路径只作为未知，不和有证据路径配对。

机场体检将用量、月费和检测历史分别读取，同一机场刷新失败可保留之前确实读到的数据，换机场清空旧值；不完整历史不能写成没有记录或零轮。排行保留确实读到的次数并标明不完整，不参与完整延迟指标排序。单节点配置版本列表失败仍读当前配置，不丢弃其他节点；推荐 10 分钟快照只复用完整读取。

## L-004 下载短响应、计速与备用源要分开判断

下载响应过短必须报告 response_too_short，不能计入速度。区分达到容量、有足够稳态、超时或取消；稳定值来自实际读取窗口，初始峰值和未稳定均速分别显示。备用源按目标/限流原因选择，条件不同的结果不直接比较，不因后处理抹掉真实已读字节。入口 application/workbench_download.go，读取与判定 core/speedtester/download_stream.go、download_stability.go。

下载 v3 在 `ac7b793` 前后分别使用共享或独立的建连／正文时限，直到 v4 才可按版本区分。旧 v3 保留实测速度，但不参与同条件比较或速度排名；不猜测时间边界，不迁移历史。

## L-005 从 Clash Verge 同步订阅时保留账户关联并支持同步名称

从 Verge UID 关联原 CST 订阅 ID，首次仅唯一完整 URL 可自动建议关联，同名不合并。只读 remote 及本机 proxies 缓存，经 prepared fetch 复用更新节点、变更记录和用量链；失效时保留原存储与历史。同步名称可独立选择。入口 core/profiles/verge.go、application/verge_subscriptions.go。

## L-006 解锁地区正反向规则与 Antigravity 批量风险及耗时归因

解锁白名单只测列出地区，!地区码排除列出地区，空列表不限。当前地区规则控制新检测，检查器保留旧证据和样本入口并标明跳过原因，不用旧结论解除跳过。Antigravity 不加入自动精选和默认全选，手动勾选保留批量风险提醒、旧规则快照和地区前置检查。模型业务判据、地区响应与代理建连累计是不同量，代理耗时可含 CF 独立观察。下线服务保留历史只读回放。多样本证据转 L-019。

## L-007 订阅抓取路径、手动冷却豁免与换链接用量连续性

新版缺用量先按 version-consistency 查固定数据根，显式目录高于环境/配置路径；不要另建空库替代原数据。手动重刷不受普通 30 分钟冷却，真实 429 回退时限仍保留。区分订阅抓取路径和错误，失败保留原缓存。改 URL 用稳定账户 ID 保留日/14 天用量连续性；仅刷新用量不换配置。

## L-008 延迟单批次轻量进度、同名节点跨配置连续性、三处结论对齐与双栈回退

延迟活跃批次仅取轻量汇总，单条明细按需读取并复用缓存。订阅版本变化按完整身份读相应配置范围，不能因同名合并两条节点；新旧范围须显式区分。工作台、详情、报告共用响应/耗时判据，取消和没有执行不算失败。双栈地址族只在成功建连后固定。入口 latency_scopes.go、latency_batch_progress.go、latencyHistory.ts、latencyReport.ts。

工作台周统计和检查器共用延迟历史读取。缺失或重复游标时立即退出并报告历史未读完整，不把重复页或只读一部分的记录用于完整统计；同时间不同 attempt ID 的合法页仍能续读。

## L-009 Windows 平台适配、本地构建、Node 26 测试与未初始化数据页连接状态

Windows 构建 Wails 需 -tags production，先构建前端并补齐 legacy embed；跨桌面 WebView2 句柄失败可用本地 --web 作隔离开发验证，不等于原生验收。Node 26 测试用每进程 localStorage 文件，Windows 串行 worker，避免 SQLite 锁。Vite 只在当前 Node 支持 `--localstorage-file` 时注入该参数；旧 Node 会在 Vitest 启动 worker 时直接退出，父进程可能只报 EPIPE。初始无数据根时，独立显示后端已连和待初始化。Windows 物理出口用 IP_UNICAST_IF / IPV6_UNICAST_IF 与可验证的 DNS，相关源码见归档。

## L-010 SQLite 连接池 Pragma、Windows 文件 URI、v11 升级门禁与事务清理

SQLite 外键、busy_timeout 等按连接设置；Windows 盘符 URI 不作 authority。v11 升级先验证 WAL 完整备份并在缺权限时阻止 DDL。历史清理事务化且保留进行中；孤儿检查只读。见 core/history/db.go、sqlite_uri.go、upgrade_backup.go、cmd/history-orphans/main.go。

## L-011 节点身份与配置修订解耦、YAML 别名归一化、VLESS 特殊 TLS 与导出保真

对 YAML 别名节点递归归一化，配置语义相同才可视为等价。订阅账户、节点 identity 与配置 revision 各自保留。VLESS pcs/vcn 等不可保真的配置拒绝导出，不能静默弱化 TLS；旧 revision 平时可回看、不能冒充当前结果。

## L-012 持续监测预算准入、物理网卡绕 TUN 与本机通知去重

持续监测采用全局预算准入，重启或暂停不重置预算；暂停仍允许显式单次触发。绕开 TUN 时分别核实 DNS 和 socket 物理网卡，未验证不显示已绕过。通知默认关闭、分权限与状态，并按阈值去重。历史按键分页，覆盖不完整要明示。

## L-013 解锁探测判据（Netflix / YouTube / AI / Disney+）与出口 IP 类型多数票

Netflix Fast 已给判据时不让后续 DoH 超时吞结论，双片目探测独立；网页可达不等于真实播放/聊天可用。YouTube pagead 域名不当作地区拒绝证据。解锁规则必须区分地区拒绝、挑战、传输失败与缺证据，旧检测保留。IP 类型用独立数据源一源一票，不用单源回退强判。有疑义回到各探针具体版本、响应和失败阶段。

## L-014 自动精选本地订阅与设置保护、入口百条分批画像、Clash 双轮对照与报告导图

自动精选依旧配置隔离失败，端口被占采用临时端口，不覆写默认设置；保存前重读其他设置；按用途保留报告证据，Antigravity 不进入自动精选。入口画像按最多 100 地址分批；Clash 与物理网卡各两次作对照，双败归为不稳定。报告导图复核数字字距。

## L-015 Windows Clash Verge 命名管道、同名节点换端口变更抵消与非 Darwin 场景推荐

采样计划是严格比较条件的一部分。Antigravity 从 8 次改到 1 次时保留两组各自的统计，另在当前完整节点身份、相同业务规则与已核实的实际路径下查近期明确拒绝。单次新通过可入选，拒绝后累计至少两次可核实的通过可降低风险优先级，历史原因继续可见。纯超时、限流、未核实路径和旧 revision 不提供这项拒绝证据。

Windows Verge 读标准两份 YAML 并使用现行 Mihomo 命名管道。同节点换端口但身份逻辑相同，变更计数不记成同时新增和下线。推荐以现有来源和当前配置范围为准，日常用 Cloudflare 有足量采样、下载优先稳定、AI/流媒体以业务通过为门槛；旧配置仅作参考，当前首选/次选方可导出。

AI 推荐先检查最近一轮业务证据，再在同账户、节点身份、配置版本及冻结检测条件内计算历史。只统计成功轮数会让间歇性明确拒绝的节点排在连续通过的节点前。保留两种分母：已确认的业务结果中有多少通过，实际检测的轮次中有多少能确认业务结论。429 或超时属于未确认，单次业务通过保留资格。Antigravity 的 Google 地区和 CF 出口各自比较，节点标注地区只用于页面分组。排序和反例见[推荐回归](../frontend/src/__tests__/ai-recommendations.spec.ts)。

## L-016 延迟 Keep-Alive 复用、Windows TUN Fake-IP DNS 绕过与轮次并发锁

先记 TTFB 再按上限排空小响应到 EOF，保持 Keep-Alive，不把排空计入首字节。物理 DNS 必须绕开 Fake-IP 范围并分别验证网卡事件；测量轮次并发锁防 SQLITE_BUSY_SNAPSHOT，执行错误和未执行原因按原状态落位。

## L-017 UI 必须从本项目使用流程形成构图，不能用模板换皮替代重构

全范围概况、当前视口明细和显式全量排序各有自己的读取范围。换时间窗需要更新查询截止时间并使旧缓存失效；这一步曾在「每页全部」对所有节点发出完整历史查询。回归时保持首屏静止，分别统计摘要覆盖、明细身份数、传输字节与挂载行。服务与出口可复用同次成功投影，但分类依赖的原始字段必须保留。例如 IPPure 风险 20/100 而 Cloudflare 子查询被拒时，遗漏 CF 状态会把单源异常计作正常。[摘要查询](../core/history/observation_scope.go) · [改窗回归](../frontend/src/__tests__/quality-scope.spec.ts)

跨页回看携带原始记录、来源、观测时间与完整配置身份。手动轮次分页可能横跨多个节点，按原轮次读完并核对选中的 attempt 后再展示其同节点兄弟项。监测样本保留运行和样本编号。监测草稿取线路页最终筛选范围，状态分段、质量门槛和屏外行都参与确定名单。创建、立即启动和下次恢复分别由现有操作决定。[记录身份](../frontend/src/readingEvidence.ts) · [阅读器入口](../frontend/src/components/home/openWorkbenchEvidence.ts)

工作台 UI 沿找线、读图、比较、账户、监测与记录动作组织。不要因通用换皮丢功能，保留来源和节点 scope、服务目录、浏览位置、取消和保存。真实验收看关键操作与旧功能，而非静态画面；窄屏/双主题走完整动作。详见 ui-rebuild-20261118.md。

综合与延迟的阅读器把当前节点、最新已保存观测、整轮 A/B 和单站选择分别保存。点单站只换该站证据，显式点「按此轮对照所有站点」才改 B。旧手动记录经 attempt 找回原整轮；单站时间取本站实际采样，整轮按最后观测排序。零样本的未执行也能成为最新记录。测试要在站点范围只选一部分时固定历史 A，并核对最新摘要的站点与读数都保持。

站点 A/B 比较同时核对节点与配置、业务来源、方法版本、目标 URL、实际路径、批次采样数、超时和统计口径。当前 Go 测量路径快照未写入节点连接 IP，历史原始 JSON 可保留已有字段。缺少所需证据时并排显示 A/B 原值及「不可比」，不能用节点配置中的地址或 DNS 返回值补写实测路径。正向差值须用证据完整的离线夹具覆盖。[比较逻辑](../frontend/src/components/home/observationReading.ts) · [测量路径结构](../core/speedtester/download_egress.go)

## L-019 服务逐次采样、地区漂移与悬浮卡交互

历次记录和一轮内第 N 次是两个序列。显式打开某项历史时，标题、图表与样本详情跟随该服务，不受工作台检测选项限制，也不回退到基础 HTTP 监测。多次服务结果在 `result_json.details.sample_records` 保存实际发起的样本，计划/完成次数分开；提前限流或取消不造缺项，旧汇总不反推逐次证据。Google 地区只认 `fetchUserInfo`，CF 国家/机房/IP 是独立观察；缺返回不写成地区拒绝，重复同样的有效观测才有资格说未见漂移。业务摇摆、地区/IP 漂移和代理建连次数各自显示。无需 SQLite 迁移，不由快捷选项自动启动检测。

工作台的解锁气泡由触发器与单个 Teleport 卡共同维护。单加延时不能解决面板不接收鼠标；自动收起同时检查鼠标和键盘焦点，不能因另一种输入离开而误关正在读的样本。筛选移除触发器时可能没有 `mouseleave`，渲染后清理失去锚点的卡片。验收从胶囊移到卡片并读取第 N 次，含输入方式切换、Esc 和筛掉当前行。保留逐次异常，已发起但在响应头前超时的普通探针仍占原样本位置，既不填 HTTP 状态，也不算业务判据未通过。[多样本检测证据](service-drift-evidence.md)。

## 历史覆盖与细节

[2026-12-01 前项目记忆](project-memory-archive-20261201.md)保留前期的详细参数、提交索引、失败案例与复盘覆盖。活跃规则以本页和当前代码为准，历史读数不作为现行版本验收。
