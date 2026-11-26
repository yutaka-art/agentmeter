# STEP 05-04 Adapter — 実装上の判断（提案、正式ADR採番なし）

agent-adapter.md（ADR 025〜035 の範囲）、isolation-policy.md、threat-model.md、証跡（log-01、spike-reproduction、参考 PoC v0.1.0 初版ソース）に基づく。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| A-1 | SDK `@microsoft/copilot-sdk@2.0.1` は Host repo に導入しない（案 A）。mapping は証跡で確認できた形のみを `unknown` 入力から防御的に解析する純粋関数。実 SDK 型との照合は 05-05 の Agent Worker イメージ構築時 | SDK と PAT は Agent Worker 内だけに置く設計。Host にネイティブ runtime / FFI を入れない | Owner承認済み（2026-11-26、推奨案 A） |
| A-2 | ports：`AgentAdapter`（initialize / diagnose / listModels / getCapabilities / createSession / dispose）、`AgentSession`（execute(signal) / onEvent→unsubscribe / getUsage / abort / dispose）。SDK 型は露出しない | 設計どおり | 提案 |
| A-3 | 契約違反・fail closed（未知モデル、明示 effort 非対応/未検証、chat に workspace、coding に workspace なし、timeout 不正、二重 execute、dispose 後使用）は `AgentAdapterError` の promise rejection。実行中の失敗は `ExecutionOutcome.status`（例外にしない） | 「明示設定非対応なら失敗」、エラーと結果状態の分離 | 提案 |
| A-4 | 1 session = 1 prompt（2回目は `session_busy`） | 試行ごとに session 新規作成（engine 設計） | 提案 |
| A-5 | adapter は `AdapterEvent`（type / source / occurredAt / correlationId / payload）だけを出し、id・sequence・receivedAt・envelope は `EventRecorder` が付与 | adapter による順序の偽装を防ぐ | 提案 |
| A-6 | capability 名：toolFreeChat / coding / effortControl / usageReporting / modelObservation / permissionEvents / cancellation（3値） | 設計は「caps」の概念のみ | 提案 |
| A-7 | `dispose()` / runtime stop は `StopResult {stopped, errors[]}`。`stopped:false` は後続 trial 不可の根拠 | SDK `client.stop()` がエラー配列を返す実測 | 提案 |
| A-8 | mock behaviours 12種：correct / incorrect / timeout / error / missing-usage / model-mismatch / policy-violation / permission-denied / multi-model / cancel / gap / dispose-failure（＋runtime stop failure）。mock は通信・SDK・コード実行なし | 設計の mock 契約 + 「denied permission 単独は違反としない」 | 提案 |
| A-9 | policy 判定は adapter で行わない。mock も file.changed / permission の事実だけを出す | 違反判定は guard / engine | 提案 |
| A-10 | SDK event mapping：`assistant.usage`→`usage`（model と token 数のみ）、`tool.execution_start`→`tool.started`（引数を複写しない）、`session.error`→`error`（メッセージを複写しない）。それ以外は未マップ（推測で作らない） | 証跡で確認できた3種のみ。秘密混入防止 | 提案 |
| A-11 | `assistant.usage.data.cost` は単位未検証のため Nano AIU に変換しない（per-call reportedCost は `unsupported`） | 根拠なし換算禁止 | 提案 |
| A-12 | `getMetrics()` mapping：modelMetrics の usage を合算、`totalNanoAiu` は安全整数か整数文字列のみ、`aiCreditsStatus !== complete` は partial + warning。`requests.count` の意味は未検証のため model request 数へ割り当てない | 証跡 log-01。usage event 数と request 数の区別 | 提案 |
| A-13 | `inputIncludesCache` は tokenDetails から推定：input+cache_read+cache_write = inputTokens なら true、input = inputTokens なら false、他は unknown。モデル間で不一致なら unknown。`outputIncludesReasoning` は unknown | log-01 で 15+58172+15102=73289 を確認。一般化は断定しない | 提案 |
| A-14 | diagnostics：certificates / rest / tls / sdk / auth / models を独立に報告。REST 200 かつ SDK 未認証は CA/TLS を示唆 | IMP-049 / IMP-050、Spike の障害切り分け | 提案 |
| A-15 | 診断詳細などのテキストは `sanitizeText`（PAT 形式・Bearer・秘密鍵・home パスの除去、500文字上限）を通す。安全網であり、秘密を流さないことが前提 | IMP-052 | 提案 |

## 未実装（後続 STEP）
- 実 `CopilotAgentAdapter` クラス（Worker 内 SDK 呼び出し、Host との通信）と実機 contract test：05-05 以降、Guard 合格後。
- Worker 内 probe（証明書、REST、SDK 起動/認証、モデル一覧）：05-05。
- workspace port と mock の候補ファイル生成：05-05 / 05-06。
- event payload の type 別 schema：mapping 確定後。

## 05-05c での更新（SDK 2.0.1 型宣言との照合、2026-11-26）
- A-10 / A-11 を更新：`assistant.usage` の `reasoningTokens` を mapping に追加。per-call の reportedCost は `data.copilotUsage.totalNanoAiu`（型宣言「Total cost in nano-AI units for this request」）から取得し、`data.cost`（「Model multiplier cost for billing purposes」、experimental）は引き続き Nano AIU に変換しない。
- `tool.execution_start` の `arguments` は型上 JsonValue であり、引き続き複写しない。

- 2026-11-26（live B01 2回目後）：`tool.execution_start` の `toolName`（built-in 名、`^[A-Za-z0-9_.:-]{1,64}$` のみ）を `tool.started` payload に記録。`arguments` は引き続き記録しない。
