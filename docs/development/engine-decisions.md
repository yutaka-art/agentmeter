# STEP 05-06 Engine / B01 — 実装上の判断（提案、正式ADR採番なし）

benchmark-engine.md（ADR 036〜047 の範囲）、scenario-design.md（ADR 048〜057）、cli-reference.md に基づく。

## 05-06a B01 シナリオ
| # | 判断 | 状態 |
|---|---|---|
| E-1 | `benchmarks/B01/`：fixture（README / `src/tasks.mjs` / 公開テスト2件）は PoC 参考 ZIP から無変更、hidden 受け入れテスト10件は import パスのみ `../src/tasks.mjs` に変更、`prompt.md` は PoC の PROMPT 文字列 | 提案 |
| E-2 | `scenario.json`：allowedPaths `src/tasks.mjs`、readablePaths、evaluationTests、expectedTests（12件の名前）、timeout 120s / 評価 60s、policy（shell / network / MCP / install 禁止、書込は allowedPaths のみ）。P0 では緩めた policy を読み込み時に拒否 | 提案 |
| E-3 | hash：fixture = ファイル一覧（path / sha256 / size）の sha256、prompt = prompt.md、evaluator = 評価テスト一覧 + 期待テスト名、policy = パス・policy・timeout の canonical JSON | 提案 |
| E-4 | 校正ファイル（reference / partial）は `calibration/` に置き、fixture・agent には渡さない | 提案 |
| E-5 | 評価は trusted な fixture のテストと hidden テストを Host から渡し、候補は allowedPaths のファイルだけ | 提案 |

実測（実 evaluator）：元の fixture は FAIL、reference は PASS 12/12、partial（items のみ修正）は FAIL、公開テストの改変は評価前に unauthorized として検出。

## 05-06b Engine
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-6 | `createPlan`（domain、純粋）：configurationId `c01..`、trialId `trial-001..`、最大20試行、auto routing（`auto` / `auto-*` / `fusion` を含む ID）・未知・重複モデル・effort 混在を拒否、作成後 freeze | 不変 plan、固定モデル、effort 条件を揃える | 提案 |
| E-7 | 実行順：balanced（seed で初期順を決め、round ごとに1つずつ rotate）、sequential、round-robin、random（seed で全試行を shuffle）。PRNG は mulberry32 | 決定的・再現可能 | 提案 |
| E-8 | 試行の順序：workspace 作成 → session 作成 → event 購読 → 実行 → 最終 usage（失敗時も取得を試みる）→ session 停止確認 → モデル照合 → export → 転送検証 → 独立評価 → workspace 破棄 | benchmark-engine.md の順序 | 提案 |
| E-9 | 中断（以降の試行は notStarted）：cancel、session / evaluator / workspace の停止・削除が未確認、model mismatch、完了したのに model 未観測、予算到達、予算設定時に費用が追跡不能、session 設定拒否（configuration_error）、基盤エラー | 「停止確認不能なら後続不可」「mismatch は既定 abort」「追跡不能で後続停止」 | 提案 |
| E-10 | 続行：評価 FAIL、timeout / agent error（停止確認済み）。timeout 等でモデルが一度も観測されない試行は eligibility `unverified`（固定モデル比較から除外、ただし attempt として記録） | 「timeout は停止確認できたときのみ続行」。consistency 規則（unverified は eligible 不可）と整合 | 提案・要確認 |
| E-11 | 許可パス外の変更・転送検証失敗は execution `policy_violation`、evaluation `not_evaluated`、eligibility は eligible のまま（モデルの失敗として数える） | 違反は成果物で判定、denied permission 単独では違反にしない | 提案 |
| E-12 | `requireUsage` で usage が missing の試行は eligibility `unverified`（exit 4 相当は 05-10） | cli-reference | 提案 |
| E-13 | 時間：workspace / initialization / agent / usage / evaluation / cleanup / total を monotonic clock で計測。api は SDK 値が来るまで `unsupported` で total に加算しない | 「API は内部時間で加算しない」 | 提案 |
| E-14 | 永続化は 05-07。Engine はメモリ上の canonical records と summary（planned / attempted / notStarted / abortReason）を返す | STEP 分割 | 提案 |
| E-15 | ports 追加：WorkspaceProvider（create / export / destroy）、CandidateTransfer（inspect）、IndependentEvaluator（evaluate）。実装は mock workspace、HostCandidateTransfer、ContainerEvaluator | application は port のみ使用 | 提案 |

実測：unit 176件（pass 175 / skip 1）。mock end-to-end の全文書が schema と consistency を満たす。実 evaluator を使った end-to-end（mock adapter の正答 / 部分修正）で passed 12/12・failed、管理コンテナ残存 0。

## 未実装（05-06c 以降）
- 実 Agent Worker 内の workspace（書込制限、SDK tool deny、ファイル export）と CopilotAgentAdapter。live coding は実装・mock 確認後に Owner 同意を得て実施。
- 試行結果の保存（05-07）、集計（05-09）、CLI 接続（05-10）。
