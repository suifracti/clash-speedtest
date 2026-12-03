# Windows Web 离线验收截图

本页截图全部来自源码 b8907f212a4ba63d6fd8523707693e10f138747b 对应的 delivery-dist。浏览器为 Chrome 158.0.8127.89，桌面 1440×900 深色，窄屏 640×900 浅色。每个视口复跑 24 项，使用 500 个合成节点和本机回环网关。

## 下载曲线

两轮各读取 10.0 MiB。A 用时 4.00 秒，B 用时 5.00 秒。两图横轴均为 0–5 秒，纵轴均为 0–4 MiB/s，瞬时速度分别为 2.50 和 2.00 MiB/s。下方原始表以十进制 MB/s 显示。第三张使用独立构造的部分下载记录，两处缺速留空，2 秒处的唯一有效点单独呈现。

| 样本 | 桌面原图 | 窄屏原图 |
| --- | --- | --- |
| 下载 A · 同条件最新 | [1440×900](1440-dark-download-curve-a.png) | [640×900](640-light-download-curve-a.png) |
| 下载 B · 同条件前次 | [1440×900](1440-dark-download-curve-b.png) | [640×900](640-light-download-curve-b.png) |
| 部分下载 · 缺速断线与孤立采样 | [1440×900](1440-dark-download-curve-gap.png) | [640×900](640-light-download-curve-gap.png) |

## 全部选图

| 公开截图 | 尺寸与主题 |
| --- | --- |
| [综合线路列表](1440-dark-list-combined.png) | 1440×900 · 深色 |
| [下载范围五段统计](1440-dark-scope-complete.png) | 1440×900 · 深色 |
| [整轮 B 延迟对照](1440-dark-latency-whole-round-B.png) | 1440×900 · 深色 |
| [下载 A · 同条件最新](1440-dark-download-curve-a.png) | 1440×900 · 深色 |
| [下载 B · 同条件前次](1440-dark-download-curve-b.png) | 1440×900 · 深色 |
| [部分下载 · 缺速断线与孤立采样](1440-dark-download-curve-gap.png) | 1440×900 · 深色 |
| [解锁服务逐次证据](1440-dark-service-samples.png) | 1440×900 · 深色 |
| [出口原始来源](1440-dark-exit-source.png) | 1440×900 · 深色 |
| [服务矩阵及明细](1440-dark-matrix-overview.png) | 1440×900 · 深色 |
| [AI 推荐](1440-dark-ai-recommendation.png) | 1440×900 · 深色 |
| [订阅账户](1440-dark-accounts.png) | 1440×900 · 深色 |
| [账户用量](1440-dark-usage.png) | 1440×900 · 深色 |
| [订阅体检](1440-dark-checkup.png) | 1440×900 · 深色 |
| [手动轮次](1440-dark-manual-round.png) | 1440×900 · 深色 |
| [监测任务](1440-dark-monitor-saved.png) | 1440×900 · 深色 |
| [监测运行记录](1440-dark-monitor-runs.png) | 1440×900 · 深色 |
| [筛选范围草稿](1440-dark-filtered-draft.png) | 1440×900 · 深色 |
| [显示偏好](1440-dark-settings.png) | 1440×900 · 深色 |
| [数据与备份](1440-dark-data.png) | 1440×900 · 深色 |
| [AI 推荐原始记录](1440-dark-ai-pinned.png) | 1440×900 · 深色 |
| [体检原始记录](1440-dark-health-pinned.png) | 1440×900 · 深色 |
| [综合详情](640-light-combined.png) | 640×900 · 浅色 |
| [下载范围五段统计](640-light-scope-complete.png) | 640×900 · 浅色 |
| [Google 单站独立选择](640-light-latency-google-independent.png) | 640×900 · 浅色 |
| [下载 A · 同条件最新](640-light-download-curve-a.png) | 640×900 · 浅色 |
| [下载 B · 同条件前次](640-light-download-curve-b.png) | 640×900 · 浅色 |
| [部分下载 · 缺速断线与孤立采样](640-light-download-curve-gap.png) | 640×900 · 浅色 |
| [解锁服务逐次证据](640-light-service-samples.png) | 640×900 · 浅色 |
| [出口最新记录](640-light-exit-latest.png) | 640×900 · 浅色 |
| [服务地区矩阵](640-light-service-matrix.png) | 640×900 · 浅色 |
| [AI 推荐](640-light-ai-recommendation.png) | 640×900 · 浅色 |
| [单账户体检](640-light-single-account-health.png) | 640×900 · 浅色 |
| [手动轮次](640-light-manual-round.png) | 640×900 · 浅色 |
| [监测原始样本](640-light-monitor-sample.png) | 640×900 · 浅色 |
| [筛选范围草稿](640-light-filtered-draft.png) | 640×900 · 浅色 |
| [显示偏好](640-light-settings.png) | 640×900 · 浅色 |
| [数据与备份](640-light-data.png) | 640×900 · 浅色 |
| [跨页服务证据](640-light-shared-service.png) | 640×900 · 浅色 |
| [原记录返回线路](640-light-record-workbench.png) | 640×900 · 浅色 |
| [监测读取失败](640-light-monitor-error.png) | 640×900 · 浅色 |

[图片与构建指纹 JSON](index.json) · [SHA-256 清单](SHA256SUMS.txt)
