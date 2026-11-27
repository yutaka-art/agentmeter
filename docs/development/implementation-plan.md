# Phase 05 Implementation Plan — STEP 04-11 / ADR 113〜120

開始時点：05-01完了、GO承認。各STEP完了時にOwnerレビュー・再現・承認。名称/工程は承認要旨から復元。

| STEP | Workstream | 成果 / gate | 状態 |
|---|---|---|---|
| 05-01 | Isolation Spike | Docker/SDK/auth/smoke/eval/stop検証 | 完了 |
| 05-02 | Bootstrap | repo/TS/ESM/CLI/test/docs基盤 | 次 |
| 05-03 | Domain / Schema | canonical types, Ajv, fixtures, validation | 未着手 |
| 05-04 | Adapter | contract/mock/Copilot mapping/diagnostics | 未着手 |
| 05-05 | Execution Guard | OS隔離/egress/transfer/credentials/lifecycle。live coding前ゲート | 未着手 |
| 05-06 | Engine / B01 | 固定条件、trial、独立評価、mockと安全確認後live | 未着手 |
| 05-07 | Persistence / PoC Import | atomic storage/schema/provenance | 未着手 |
| 05-08 | Cost Analyzer | exact bigint/reconciliation/coverage | 未着手 |
| 05-09 | Statistics | rates, distributions, exclusions, cost/success | 未着手 |
| 05-10 | CLI | 全P0 command/flags/exit codes | 未着手 |
| 05-11 | HTML | 7 views、offline/shareable | 未着手 |
| 05-12 | B02 Feature | sort、校正 | 未着手 |
| 05-13 | B03 Refactor | structural+dynamic | 未着手 |
| 05-14 | B04 Unit Test | mutation評価、偽装対策 | 実装・校正完了 |
| 05-15 | Security / E2E | 枯渇・漏洩・迂回・platform・回帰 | 実装・検証完了（macOS・Linux 実 Docker は未実測） |
| 05-16 | CI/CD / npm | build、pack、install、supply chain | ワークフロー作成・ローカル検証（GitHub 未実行） |
| 05-17 | Release Readiness | P0 checklist/Owner GO/デモ | 未着手 |

## バージョン目安
0.2 core/early security、0.3 B01、0.4 cost、0.5 HTML、0.6 B02〜04、0.7 security/packaging、0.9 public preview、1.0 stable。公開は日付で自動承認しない。

## 登壇までの予定（2026、当初の目標）
| 時期 | 目標 |
|---|---|
| 11/27–30 | Spike/core |
| 12/1–5 | B01 |
| 12/4–8 | Cost |
| 12/7–12 | Dashboard |
| 12/9–14 | B02〜04 |
| 12/12–16 | Release gate |
| 12/15–17 | Demo準備 |
| 12/18 | GitHub Year End Jam |

A: 全4カテゴリ+公開ゲートを満たしたpublic preview。B: 内部B01+分析+HTML。C: オフラインPoCデモ。安全性の不足を日程のために緩和しない。進行により日付は再見積もりする。
