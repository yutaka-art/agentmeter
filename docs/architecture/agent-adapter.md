# Agent Adapter — STEP 04-03 / ADR 025〜035

| Port | 責務 |
|---|---|
| AgentAdapter | initialize, diagnose, listModels, getCapabilities, createSession, dispose |
| AgentSession | execute(signal), onEvent（unsubscribe返却）, getUsage, abort, dispose |

Model/Provider/Vendor/Agentを別概念に。capabilityはsupported / unsupported / unknown。SDK依存型をdomainへ漏らさない。session設定：固定モデル、chat/coding、effort、workspace、timeout、policy/isolation。memory/crossSessionStoreは無効。chatはtoolなし。キャッシュ初期化を保証しない。effortのrequested/applied/observedとprovider-default/applied/unsupported/unverifiedを保持。明示設定非対応なら失敗。異ベンダー同名effortの等価性は仮定しない。

AgentEvent: schemaVersion, id, sequence, experimentId, trialId, sessionId, adapter, type, receivedAt, occurredAt(nullable), correlationId, payload, source。session/model request start/completed、usage、tool start/completed、permission request/resolved、file change、error/cancel、gap。未観測イベントは作らない。

Usage: input/cache/output/reasoning/call counts/timeはnullable。costはnative metricと整数文字列。usage event数、request start/completed、tool startを区別。requested/observed modelsを保存しmatched/mismatch/unverified判定。mismatch/unverifiedは固定モデル比較から除外。複数観測モデルも保持。

Mock契約：correct/incorrect、timeout、error、missing usage、mismatch、policy violation、multi-model、cancel、gap、dispose失敗。実SDKの権限・event・stopエラー配列を検証。停止確認不能なら後続不可。SDK型宣言の実測はevidence参照。
