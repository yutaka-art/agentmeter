# Backlog — 12 Epic / IMP inventory

12 Epicの意味は復元済み。個別issue ID・正式タイトル・見積りは原文未取得。下表は実装に使える作業単位に再整理したもの（仮の正式採番をしない）。

| Epic | 主なP0作業 | 対応STEP |
|---|---|---|
| Core | strict ESM、ports、domain、schema | 02–03 |
| Adapter | Copilot/mock、capabilities、events/usage、model verification | 04 |
| Security | OS隔離、allowlist、最小認証、停止、transfer | 05,15 |
| Engine | plan、strategy、trial state、cancel/budget、cleanup | 06 |
| Scenarios | B01〜04、fixture/hash、calibration | 06,12–14 |
| Data | storage/schema/atomicity、PoC importer、origin | 07 |
| Cost | BigInt、rule、reconcile、driver、cache | 08 |
| Stats | rates、coverage、分布、cost/success | 09 |
| CLI | doctor/models/benchmarks/smoke/run/compare/results/analyze/report | 02,10 |
| Dashboard | 7 views、offline/shareable、安全表示 | 11 |
| QA/CI | unit/mock/contract/e2e/security、matrix/scan | 15–16 |
| Distribution | pack/install、docs/license、release gate | 16–17 |

## 改善要件の採番管理
- IMP-001〜047：過去に採番された範囲。各番号の原文・タイトル・状態を確認できないため、欠番扱いではなく「原文要照合」。上記Epicに統合された実装要件を使用し、正式番号への割当は元一覧が取得できたときに行う。
- 以下のIMP-048〜055はSpike最終判定で確認できたもの。すべてP0、製品への実装は未着手（Spike実証とは別）。

| ID | 内容 | 実装受入の要点 |
|---|---|---|
| IMP-048 | CA証明書の必須依存関係化 | worker buildでca-certificates/SSL、証明書読取可能 |
| IMP-049 | doctorによる証明書ストアの確認 | absent/invalidを明示、秘密出力なし |
| IMP-050 | 認証・TLS・通信障害の切り分け | REST/SDK/TLSの結果を独立表示 |
| IMP-051 | Fine-grained PATによる明示的認証 | token + useLoggedInUser:false、短期最小権限 |
| IMP-052 | 認証情報の一時転送・保存防止 | stdin、秘密なしbuild/log/result、残存試験 |
| IMP-053 | コンテナのリソース制限検証 | cgroup実値、枯渇/異常試験 |
| IMP-054 | Host側からの強制停止・削除制御 | deadline/kill/verify/remove、失敗時abort |
| IMP-055 | 独立評価の入出力プロトコル | Host判定、schema、偽装/過大/不正出力拒否 |

## 未採番の明示的作業候補（再構成）
P0: egress bypass negative tests、agent workspace制限、保護hash/転送、credential redaction、model observed mismatch、usage event vs request、missing reason、offline report XSS、all-attempt cost/success、PoC原始JSON回収、SDK stop配列の失敗処理。P1: resume/migration、long-context/1h価格検証、waterfall/simulation、跨experiment比較。P2: Pareto/advisor。他設計にある事項を取り漏らさないための索引であり、新規承認済みIMPではない。
