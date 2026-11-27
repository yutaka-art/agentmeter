# STEP 05-08 Cost Analyzer — 実装上の判断（提案、正式ADR採番なし）

cost-analyzer.md（ADR 068〜078 の範囲）に基づく。実装は `src/domain/cost/cost-analyzer.ts`（純粋、BigInt）。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| C-1 | reported（SDK 値）・recalculated（規則による再計算）を別フィールドで保持し、reported は変更しない。estimated は P1（未実装） | 3 区分の分離 | 提案 |
| C-2 | 規則 `empirical-normal-v1`：`(uncachedInput×200 + cacheRead×10 + cacheWrite×250 + output×1000)×1000`、applicability `empirical`、validatedModels は一致を確認できた `gpt-6.2-sol` のみ。それ以外のモデルは `unsupported`（計算しない） | PoC 10 試行と 2026-11-26 live 5 件（smoke + B01 4 件、per call）で完全一致。一般の公式料金式とは断定しない | Owner承認済み（2026-11-27） |
| C-3 | uncachedInput は `inputIncludesCache=true` なら input − cacheRead − cacheWrite、`false` なら input、`unknown` なら計算しない（incomplete）。負になれば invalid | 意味が不明な値で計算しない | 提案 |
| C-4 | reasoning は別に加算しない（output に含まれる前提。live で output そのままで一致） | 二重加算禁止 | 提案 |
| C-5 | per-call の tokens が揃っていれば per call、なければ totals で計算し `aggregate_only` 警告。規則は線形なので料金区分が同じなら結果は同じ | 「適用は per-call の料金区分」。PoC 取り込みは totals のみ | 提案 |
| C-6 | long context / 1h cache の区分は検出できないため、全結果に `tier_not_verified` 警告 | P1 の裏付け待ち | 提案 |
| C-7 | 照合：matched / mismatch（signed difference = recalculated − reported、許容誤差 0）/ incomplete / unsupported / unavailable / invalid | 設計どおり | 提案 |
| C-8 | 構成ごとの集計：attempted（失敗・除外を含む全試行）、withReportedCost、reportedCoverage、reportedTotal（全試行が complete のときだけ。部分合計は `reportedKnownSubtotal` として別名）、eligiblePassed、costPerSuccess（total ÷ eligible かつ passed、商と余りの整数。0 成功・不完全なら null） | 「known subtotal を真の total と呼ばない」「費用/成功は全 attempted の完全費用 ÷ eligible passed」 | 提案 |
| C-9 | cacheReadRatio = cacheRead ÷ input（input が cache を含む場合のみ、input 0 なら null） | 分母の定義 | 提案 |
| C-10 | `analysis/cost-analysis.json`（kind `agentmeter.cost-analysis`、新 schema）として保存、再生成可能（mutable） | data-model の analysis 配置 | 提案 |

実測：live 5 件の per-call データと PoC log-01（totals）で reported と完全一致（unit test）。
