# AgentMeter Project Handover Package v1.0

**基準日：2026-11-26 (JST) | Phase 05 / STEP 05-01 完了・GO承認済み | 次：STEP 05-02 Project Bootstrap (v0.2.0)**

AgentMeterのWork / Codex移行用資料。製品のv1.0ではなく、引き継ぎ資料のバージョン。実装済み製品、公開許可、セキュリティ認証を意味しない。

## 最初に読む順序
1. [PROJECT_STATUS.md](PROJECT_STATUS.md) — 進捗、GOの範囲、未解決事項。
2. [AGENTS.md](AGENTS.md) — 作業規約、禁止事項、承認ゲート。
3. [PROJECT_CONTEXT.md](PROJECT_CONTEXT.md) — 背景・スコープ。
4. [HANDOVER_PROMPT.md](HANDOVER_PROMPT.md) — Work/Codexに渡す開始指示。
5. [実装計画](docs/development/implementation-plan.md) / [Bootstrap作業指示](docs/development/bootstrap.md) / [設計](docs/architecture/system-design.md)。

## 収録資料
| 資料 | 内容 |
|---|---|
| docs/product-vision.md, requirements.md | Phase 01〜02の方向性・要件の復元 |
| docs/architecture/ | 全体、Adapter、Engine、Data、Cost、CLI、Dashboard |
| docs/benchmarks/scenario-design.md | B01〜B04、評価基準 |
| docs/security/ | 脅威・隔離・公開ゲート |
| docs/development/ | 17 STEP、12 Epic、改善要件、テスト、Bootstrap |
| docs/adr/ | ADR 001〜120の範囲と確認可能な決定事項 |
| docs/evidence/ | Phase 03 PoC、Phase 05 Spike、証跡インデックス・実行ログ |
| reference/ | 元のPoC ZIP（変更前の参考版。製品コードではない） |

## 証跡の扱い
- **直接確認**：現スレッドの実行ログ、取得できた4件の添付ログ、元のPoC ZIP。
- **承認内容の復元**：過去の会話で確認できる要旨。Phase 04は11 STEP承認済み。文章・採番の完全な原文は取得できていない。
- **未照合**：ADR個別の正式タイトル、IMP-001〜047の個別内容、一部PoC試行の原始JSON。欠落を推測で補完しない。再構成案は識別している。
- **今後の実装**：決定事項と実装済みを区別する。新しい意思決定が必要ならOwner承認を求める。

開発はprivate repositoryから開始。ローカルの実装先はOwner確認のうえ使用する。過去のPoCをそのまま本体に転用しない。実行ログ内に認証情報を含めない。参考ZIPはnpm配布対象外。
