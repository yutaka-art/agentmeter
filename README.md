# AgentMeter

> **Status: pre-release (v0.2.0, STEP 05-02 Bootstrap). Private. Not published. 一般公開は未承認です。**
> 非公式OSS（GitHub / Microsoft とは無関係）。MITライセンス（Copyright yutaka-art）。

## 日本語

AgentMeter は、GitHub Copilot の複数モデルを同一条件で実測し、コード品質・時間・トークン・キャッシュ・利用コスト・エージェント挙動を比較するためのローカル CLI です。特定モデルの宣伝や総合ランキングではなく、測定条件と観測事実を透明にすることを目的とします。

### 現在できること（v0.2.0）
- `agentmeter --help` / `agentmeter --version` のみ。
- 設計上のコマンド（doctor, models, benchmarks, smoke, run, compare, results, analyze, report, init）は**未実装**で、実行すると終了コード 2 で失敗します。成功を装いません。
- live AI 推論、PAT 入力、候補コードの実行は一切行いません。

### 開発（Node 22 / 24）
```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run build
node dist/cli/index.js --help
```
`npm run check` で typecheck → lint → test → build を一括実行します。

### ドキュメント
- 作業規約：[AGENTS.md](AGENTS.md) / 進捗：[PROJECT_STATUS.md](PROJECT_STATUS.md) / 背景：[PROJECT_CONTEXT.md](PROJECT_CONTEXT.md)
- 設計（Handover Package v1.0 からの原本コピー）：[docs/](docs/handover/README.md)
- Bootstrap で新たに決めた事項（提案扱い）：[docs/development/bootstrap-decisions.md](docs/development/bootstrap-decisions.md)

## English

AgentMeter is a local CLI that measures and compares GitHub Copilot models under identical conditions (code quality, time, tokens, cache, cost and agent behaviour). It aims to make measurement conditions and observed facts transparent, not to promote a model or publish an overall ranking.

**Current state (v0.2.0):** only `--help` and `--version` work. All designed commands are not implemented yet and exit with code 2. No live AI calls, no credentials, no candidate code execution. The package is `private` and is not published; public release requires the gate in [docs/security/release-checklist.md](docs/security/release-checklist.md).

Development requires Node.js 22 or 24: `npm ci && npm run check`.

Documentation policy: Japanese is the primary working language for design documents during pre-release; user-facing documentation will be provided in both Japanese and English before any public preview.
