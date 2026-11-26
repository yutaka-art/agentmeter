# System Design — STEP 04-01 / 04-02

ADR 001〜024の範囲。承認済み要旨を復元。

モジュラーモノリスのローカルCLI。Hostは信頼される制御面。Agent WorkerはCopilot通信と許可されたfixture編集のみ。Evaluator Workerは認証・ネットワークなしで候補実行。信頼されたHostで合否・集計・保存。Workerの秘密、評価期待値、成果物は別境界。生成コードの実行はEvaluator内に限定。

```mermaid
flowchart TD
  CLI[Host CLI] --> Engine[Application / Benchmark Engine]
  Engine --> Guard[Execution Guard]
  Guard --> Agent[Agent Worker: SDK + PAT]
  Agent --> Gate[Stop verify / validate artifacts]
  Gate --> Eval[Evaluator Worker: no credential / no network]
  Eval --> Judge[Trusted host judgment]
  Judge --> Store[Result Repository]
  Store --> Analysis[Cost and Statistics]
  Analysis --> Report[Offline HTML / JSON / CSV]
```

## Stack
Node 22/24、TS strict ESM、tsc、parseArgs、Ajv JSON Schema 2020-12、node:test + mock、ESLint、vanilla JS/SVG、Docker、GitHub Actions、MIT、日英ドキュメント。`@microsoft/copilot-sdk@2.0.1` 固定。Node 22.23.5 Linux amd64実測。外部サービス・CDN・telemetryなしを基本にする。

## Repository layout（設計）
```text
src/cli/commands/
src/application/use-cases/
src/domain/{benchmark,catalog,evaluation,cost,stats,profiling,models,errors}/
src/ports/{agent-adapter,session,workspace,evaluator,result-repository,execution-guard,clock}/
src/infrastructure/{copilot,mock,storage,workspace,sandbox,evaluation,telemetry,reporting}/
benchmarks/  schemas/  sandbox/  templates/dashboard/
tests/  examples/  docs/  scripts/
```
CLI bin: `dist/cli/index.js`。domainはSDK/Docker/FSに依存しない。applicationがportを使用、infraが実装。単一npm packageとし、複数package化は必要性発生後。P0はローカル実行・ファイル保存、将来Adapter追加。予算制限はbest effort。
