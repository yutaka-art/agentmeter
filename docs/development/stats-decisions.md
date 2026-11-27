# STEP 05-09 Statistics — 実装上の判断（提案、正式ADR採番なし）

benchmark-engine.md・dashboard-design.md・requirements.md に基づく。実装は `src/domain/stats/statistics.ts`（純粋）。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| T-1 | 構成ごとの件数：planned / attempted / notStarted / eligible / passed（eligible かつ evaluation passed）/ failed（eligible − passed：失敗・timeout・error・違反を含む）/ excluded / unverified | 「集計は attempted/eligible/passed/failed/excluded/notStarted」 | 提案 |
| T-2 | 率と coverage を分離：success = passed ÷ eligible、coverage は attempted ÷ planned、eligible ÷ attempted、usage complete ÷ attempted。分母 0 は null | 「rates/coverage を別表示」 | 提案 |
| T-3 | 分布（agent ms、total ms、input / output tokens、usage event 数、tool start 数）は全 attempted 試行の観測値で計算し、欠損数を併記。sample SD は n ≥ 2 のみ | 「成功試行だけで有利に見せない」「sample SD は n>=2」 | 提案 |
| T-4 | 表示状態（PASSED / FAILED / TIMEOUT / ERROR / MODEL_MISMATCH / MODEL_UNVERIFIED / EVALUATION_ERROR / POLICY_VIOLATION / CANCELLED / BUDGET_EXCEEDED）は保存せず、3 軸から導出。優先順は model mismatch → 実行状態 → model unverified → 評価状態 | engine の表示状態一覧 | 提案 |
| T-5 | 費用は cost analysis の構成別値（reportedTotal、coverage、costPerSuccess）をそのまま参照。cost analysis がなければ null | 二重計算しない | 提案 |
| T-6 | 順位付け・総合スコアは出さない | product vision「総合ランキングではない」 | 提案 |
| T-7 | `analysis/summary.json`（kind `agentmeter.summary`、新 schema、試行ごとの行 `runs` を含む）として保存、再生成可能。data-model の runs.json は summary.runs に統合 | schema 数を抑える | Owner承認済み（2026-11-27） |

実測：unit 216件（pass 215 / skip 1）。
