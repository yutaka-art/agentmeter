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
| C-11 | モデルの価格情報：SDK `listModels()` の `billing`（multiplier、tokenPrices、batchSize、longContext、discount、promo）と `rpc.models.listTokenPriceUnits()` の単位を Agent Worker で取り出し、Host で再検証して model snapshot の `pricing`（任意項目、schema v1 のまま後方互換）に保存。価格は 10 進文字列で厳密に保持、不正値は null。SDK 上は experimental | P0「価格/能力 snapshot」。`models --pricing` で表示 | 提案（2026-11-28） |
| C-12 | 推定コスト（Estimated）：Σ tokens × 価格 ÷ batchSize（呼び出し単位、prompt が standard の maxPromptTokens を超える呼び出しは longContext 価格、ない場合は unsupported）。単位 ai_credits は ×10^9 で Nano AIU に換算。有理数で厳密に計算し試行ごとに 1 回だけ四捨五入。1h cache write は区別できないため 5 分の価格を使い警告、promo 割引は適用せず警告。報告値・再計算値とは別に保持し、予算判定・成功あたりコストには使わない | cost-analyzer.md の Reported / Recalculated / Estimated 分離。live check の値（767350000）を empirical rule と同じ価格で再現するテストで式を確認 | 提案（2026-11-28） |

2026-11-28 Owner 実行の `models --adapter copilot --pricing`：29 モデル（`auto` を除く）すべてで単位 `ai_credits`、100 万トークン単位の価格を取得。`gpt-6.2-sol` は入力 200 / cache read 10 / cache write 250 / 出力 1000 で、empirical rule（Nano AIU/token ×1000）と一致（1 AI credit = 10^9 Nano AIU）。multiplier は全モデルで未提供。一部モデル（Gemini・Grok・Kimi・mai-code-2 系、gpt-5.3-codex）は cache write 価格が 0 と報告される。

実測：live 5 件の per-call データと PoC log-01（totals）で reported と完全一致（unit test）。
