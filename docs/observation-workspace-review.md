# 线路观测台全功能候选审查

交付候选源码 [b8907f2](https://github.com/suifracti/clash-speedtest/commit/b8907f212a4ba63d6fd8523707693e10f138747b)，从[首切片](workbench-observation-review.md)到本轮的[完整差异](https://github.com/suifracti/clash-speedtest/compare/be44151...b8907f2)。日用 8999 沿用 e905140；本页的验收对象是隔离 Windows Web 候选。

## 从范围到原始记录

| 在界面中怎么查 | 这一步应该看到什么 |
| --- | --- |
| 打开线路页，保持首屏静止 | 概况的已读数会推进到筛选范围的总数。每段对应一个状态，读完却没有测量的节点计入「未测／未知」。查询失败的节点保留在「尚未读全」，可单独重读。点色段或对应的文字计数能筛选和恢复。 |
| 点某条线路的延迟历史 | 最新各站值保留。选择整轮会设置 B，点击单站只改变该站的原始样本。两列分别标出时间、来源和配置，实际路径或采样口径不足时两侧原值仍可读。 |
| 在下载历史里选一次尝试 | 多项轮次须明确选择具体下载。可选择的各轮共用速度轴和经过时间轴，孤立的有效样本显示为点。采样曲线、实际字节、持续时间和全程／后段读数随该次尝试。v3 超时预算不明时不计算差值。 |
| 从解锁或出口选择旧记录 | 解锁按具体服务看业务判据与实际样本；Google 地区与 CF 出口可分别读。出口按厂商及地址族对照，一轮缺少某项就留下缺口。两种业务都可打开同一 Google/CF 原记录，再返回原来的页签、B 和单项。 |
| 从推荐、账户体检或报告点开异常 | 推荐沿用现有排名和导出条件；打开产生该理由的记录。体检的时段先展开实际观测，账户各有自己的用量与到期。手动报告和监测异常分别保留原 attempt 或运行／样本编号，日期筛选按上海时间。 |
| 从线路或监测页预填任务 | 单节点、已选择节点和筛选结果分别给出名单。筛选草稿包含屏外符合条件的节点。打开和取消只修改草稿；创建后立即启动及下次恢复是独立选项。时间带显示覆盖、样本和可回看的异常。 |
| 在偏好或数据页操作 | 工作台与偏好共享紧凑／详细密度和显示站点。数据页沿用原备份、导入和迁移入口，清理走既有预览和确认流程。 |

## 可点开的实际界面

以下为最终候选 b8907f2 在 1440×900 深色与 640×900 浅色的 Chrome 截图。机场、账户、节点及测量数值均为合成夹具。点击缩略图可查看原始分辨率。[全部 40 张界面图与指纹](workbench-observation/full/index.md)

| 工作流 | 桌面 | 窄屏 |
| --- | --- | --- |
| 范围概况与延迟 | [![500 个节点的全范围比例带](workbench-observation/full/1440-dark-list-combined.png)](workbench-observation/full/1440-dark-list-combined.png) | [![保留 A/B 时阅读 Google 六次采样](workbench-observation/full/640-light-latency-google-independent.png)](workbench-observation/full/640-light-latency-google-independent.png) |
| 下载两轮共用刻度 | [![A 用时四秒](workbench-observation/full/1440-dark-download-curve-a.png)](workbench-observation/full/1440-dark-download-curve-a.png) | [![B 用时五秒](workbench-observation/full/640-light-download-curve-b.png)](workbench-observation/full/640-light-download-curve-b.png) |
| 解锁与出口 | [![解锁整轮与服务逐次原因](workbench-observation/full/1440-dark-service-samples.png)](workbench-observation/full/1440-dark-service-samples.png) | [![分来源查看出口与信誉](workbench-observation/full/640-light-exit-latest.png)](workbench-observation/full/640-light-exit-latest.png) |
| 服务矩阵与推荐 | [![按服务查看可用线路](workbench-observation/full/1440-dark-matrix-overview.png)](workbench-observation/full/1440-dark-matrix-overview.png) | [![Antigravity 主备与证据](workbench-observation/full/640-light-ai-recommendation.png)](workbench-observation/full/640-light-ai-recommendation.png) |
| 订阅账户与体检 | [![同机场独立账户用量](workbench-observation/full/1440-dark-accounts.png)](workbench-observation/full/1440-dark-accounts.png) | [![按一个账户查看体检](workbench-observation/full/640-light-single-account-health.png)](workbench-observation/full/640-light-single-account-health.png) |
| 检测记录与监测 | [![手动轮次原始项目](workbench-observation/full/1440-dark-manual-round.png)](workbench-observation/full/1440-dark-manual-round.png) | [![监测异常样本与运行编号](workbench-observation/full/640-light-monitor-sample.png)](workbench-observation/full/640-light-monitor-sample.png) |
| 监测草稿与数据 | [![按明确失败筛选的 45 个节点](workbench-observation/full/1440-dark-filtered-draft.png)](workbench-observation/full/1440-dark-filtered-draft.png) | [![备份及数据操作](workbench-observation/full/640-light-data.png)](workbench-observation/full/640-light-data.png) |
| 工作台偏好与读取异常 | [![显示密度与站点偏好](workbench-observation/full/1440-dark-settings.png)](workbench-observation/full/1440-dark-settings.png) | [![任务读取失败状态](workbench-observation/full/640-light-monitor-error.png)](workbench-observation/full/640-light-monitor-error.png) |

最终包在桌面深色与窄屏浅色各完成 24 个离线业务场景，共 48 项。延迟同条件差值 −23、−14 ms；Antigravity 各次原记录分别为 2/8、4 个、1 个样本。两个账户用量分别为 7/40 与 19/100 GiB。推荐、体检、手动报告和监测的异常均回到所选配置及原观测，监测同时核对运行与样本编号。

## 修正过的反例

- **下载曲线刻度。** 各记录原先按自身峰值缩放。最终包中两个 10 MiB 的下载在同一 0～5 秒、0～4 MiB/s 刻度上显示。A 用时 4 秒，速度 2.50 MiB/s；B 用时 5 秒，速度 2.00 MiB/s。另用一条带缺口的记录核对两处断线与中间孤立样本。[断线与孤立点](workbench-observation/full/1440-dark-download-curve-gap.png)

- **改时间窗时的明细扇出。** 在同一真实快照上，处于「每页全部」的首页仅挂载 7 行。第一阶段从 24 小时改为 30 天却读取了全部 184 个节点的明细，合计 772 次、4,188,788 字节。定位到时间窗失效与显式全页刷新共享了节点选择。修复后，1b02543 的同一动作读取 7 个节点的 64 个明细响应、57,758 字节；3 个独立摘要批次仍覆盖 184 个节点。字节为响应体大小。
- **单源安全结论。** 最终候选的 Chrome 合成反例里，两条线路的 IPPure 风险分均为 20/100。CF 子查询返回 HTTP 403 的一条计入「有异常」，CF 成功且评分 10 的另一条计入「正常」。摘要保留这两个判据需要的字段，长样本与厂商原文仍由详情读取。
- **跨页草稿范围。** 在 500 条合成线路中点「明确失败」，再到监测页预填。按完整身份逐一核对，草稿只包含筛出的 45 条，包含屏外成员。取消后没有任务写入。
- **共享证据归属。** 在解锁、出口页分别打开 Google 地区及 Cloudflare trace，再从原始记录返回线路。四次操作均回到原业务与原 B，单项记录 ID 一致；全局项目、勾选、搜索和时间窗保持原选择。旧 revision 的只读与手动轮次分页另有定向回归。

## 真实快照与窗口性能

独立回环宿主执行正式 Web 摘要处理器、应用查询和只读 SQLite。固定快照有 198 条目录项，筛选后有 184 个完整节点身份。分别在 24 小时和 30 天窗口核对四项业务，共 1,472 个分类和最近观测时间与完整明细逐项相同。完整数据库写入、任务恢复和订阅刷新均未启动。

| 已有 30 天历史 | 正常 | 有异常 | 明确失败 | 未测／未知 | 尚未读全 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 延迟 | 56 | 29 | 5 | 94 | 0 |
| 下载 | 8 | 11 | 1 | 164 | 0 |
| 解锁 | 5 | 33 | 0 | 146 | 0 |
| 出口与信誉 | 0 | 19 | 8 | 157 | 0 |

以下性能在 3efd33b 运行。1280×800、Chrome 158，每组两次热返、12 次滚动。用户停在顶部时，真实范围 291 ms 读满 184 条，挂载 7 行；合成范围 955 ms 读满 500 条，挂载 8 行。重复三次缩小范围、返回后均复用了摘要。

| 数据与分页 | 从推荐返回线路，旧／新中位数 | 滚动最长任务，旧／新 | 新版滚动命中 |
| --- | ---: | ---: | ---: |
| 真实 184，每页 20 | 20.5／21 ms | 两版均无 ≥50 ms 任务 | 12/12 |
| 真实 184，全部 | 15／20.5 ms | 78／50 ms | 12/12 |
| 合成 500，每页 20 | 24.5／26.5 ms | 两版均无 ≥50 ms 任务 | 12/12 |
| 合成 500，全部 | 15.5／17.5 ms | 81／82 ms | 12/12 |

旧候选为 c3ff03a。500 条合成线路热进推荐的四次首绘仍需 **1.74～2.59 秒**，对应窗口均无新增读取。八组性能场景中有六组与轻量功能验收重叠，小幅差值仅供复查。此前 178 条真实节点的 399 ms 长任务来自另一截点，本轮未重现。最终源码在此后仅调整按需展开的下载图及其回归。

## 构建和复核入口

干净候选的 Vue 类型检查与生产构建通过。95 个前端测试文件共 775 项全部通过。整合时一条旧回归仍预期草稿会自动启动；按新产品合同，在重试场景显式勾选启动，并保留默认关闭及重复提交断言。Go 的 SQLite 摘要定向测试通过，历史、Web、桌面适配层和应用层通过 go vet，相关包编译通过。原生客户端安装、备份恢复及实际启动监测未在本次验收中执行。

交付候选 b8907f2 的实供入口为 `assets/index-ChWXeQp8.js`，SHA-256 为 `25c5ee2e59a9ac28acc5f8ae645d7f88868f80e74b386f22489e20f526905d31`。此前用于全范围性能对照的 3efd33b 也经独立重建，32 个静态文件逐字节相同，其入口 `assets/index-CnTCxo62.js` 的 SHA-256 为 `96174e715e4fcaf2d099d328ffd1432fa169f41299208d975921d43462583998`。范围查询只读已有 SQLite 历史。公开截图用独立合成数据；真实历史仅以脱敏统计记录。交付包再次在相同快照实测改窗，64 个明细请求覆盖 7 个节点，3 批摘要覆盖 184 个节点。[请求数与 SQLite 分类读回](workbench-observation/full/scope-readback.json)

- [范围查询与 SQLite 回归](../core/history/observation_scope_test.go) · [500 条范围、切窗及失效回归](../frontend/src/__tests__/quality-scope.spec.ts)
- [整轮和具体尝试、分页与 CF 子查询](../frontend/src/__tests__/attempt-observation.spec.ts) · [阅读器与选择范围](../frontend/src/__tests__/selection-dom-flow.spec.ts)
- [推荐与精确证据](../frontend/src/__tests__/quality-pages.spec.ts) · [账户体检](../frontend/src/__tests__/airport-report.spec.ts) · [手动报告](../frontend/src/__tests__/manual-round-report.spec.ts)
- [监测时间带](../frontend/src/__tests__/monitor-time-band.spec.ts) · [草稿、恢复与重试](../frontend/src/__tests__/monitor-selection-recovery.spec.ts) · [偏好与数据操作](../frontend/src/__tests__/settings-data-interactions.spec.ts)
