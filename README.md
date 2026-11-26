# AgentMeter

> **Status: pre-release (v0.2.0, STEP 05-02 Bootstrap). Private. Not published. 一般公開は未承認です。**
> 非公式OSS（GitHub / Microsoft とは無関係）。MITライセンス（Copyright yutaka-art）。

## 日本語

AgentMeter は、GitHub Copilot の複数モデルを同一条件で実測し、コード品質・時間・トークン・キャッシュ・利用コスト・エージェント挙動を比較するためのローカル CLI です。特定モデルの宣伝や総合ランキングではなく、測定条件と観測事実を透明にすることを目的とします。

### 現在できること（v0.2.0 開発中）
- `agentmeter benchmarks` / `results` / `analyze --latest` / `report --latest --report-format csv|json`（オフライン）。
- `agentmeter doctor [--adapter mock|copilot]`：Node・Docker・隔離用イメージ・残存コンテナ・Worker の証明書と SDK 起動を確認。
- `agentmeter run|compare --benchmark B01 --model <id> --accept-risk`：Copilot を Execution Guard（内部ネットワーク + allowlist proxy、非 root / read-only、workspace 限定の権限、独立 evaluator）の下で実行し、結果を `agentmeter-results/` に保存。PAT は非表示プロンプトでのみ入力。
- `--adapter mock` と `--plan-only` で、推論なしに計画・パイプラインを確認可能。
- `agentmeter report --latest [--shareable]`：1 ファイルのオフライン HTML レポート（7 画面、通信なし）。
- B02〜B04 は未実装。一般公開は未承認。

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
