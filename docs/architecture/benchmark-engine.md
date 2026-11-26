# Benchmark Engine — STEP 04-04 / ADR 036〜047

ExperimentPlanは不変。configurations、trial、scenario/model snapshot、seed、executionStrategyを記録。balanced（roundごとに順番rotate）既定、sequential/round-robin/random seeded。自然cacheのみ、reset保証なし。常に1 active trial。

実行順：plan検証 → workspace新規作成 → session新規作成 → event購読 → agent実行 → final usage回収（失敗時も試みる） → session/runtime停止確認 → candidate検証/転送 → independent evaluation → 永続化 → cleanup。stop failureは全体中断。実行時間と環境・転送・評価を区別。

Timing: workspace / initialization / agent / API / usage / evaluation / cleanup / total。agent主指標、APIは内部時間であり加算しない。

| 状態軸 | 値 |
|---|---|
| execution | completed, timeout, error, cancelled, budget_exceeded, policy_violation |
| evaluation | passed, failed, error, not_evaluated |
| eligibility | eligible, excluded, unverified |

表示状態：PASSED, FAILED, TIMEOUT, ERROR, MODEL_MISMATCH, MODEL_UNVERIFIED, EVALUATION_ERROR, POLICY_VIOLATION, CANCELLED, BUDGET_EXCEEDED。denied permission単独ではpolicy violationとしない。実際の禁止行為や成果物違反は別判定。

Auth/isolation/persistence異常はabort、mismatchは既定abort、通常評価FAILは続行、timeoutは停止確認できたときのみ続行。prompt送信後の自動retryなし。予算超過/追跡不能で後続停止。部分結果保存・reportはP0、resumeはP1。集計はattempted/eligible/passed/failed/excluded/notStartedとcoverage。sample SDはn>=2。失敗も含む実行費用を保持。
