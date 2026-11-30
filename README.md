# AgentMeter

> **Status: public preview (v0.2.0).** ソースは GitHub で公開（2026-11-30）。npm パッケージは `@yutaka-art/agentmeter`（`npm install -g @yutaka-art/agentmeter`、手順は [利用ガイド](docs/guide/ja.md)）。
> 非公式OSS（GitHub / Microsoft とは無関係）。MITライセンス（Copyright yutaka-art）。

## 日本語

AgentMeter は、GitHub Copilot の複数モデルを同一条件で実測し、コード品質・時間・トークン・キャッシュ・利用コスト・エージェント挙動を比較するためのローカル CLI です。特定モデルの宣伝や総合ランキングではなく、測定条件と観測事実を透明にすることを目的とします。

### 現在できること（v0.2.0 開発中）
- 課題：B01 バグ修正、B02 機能追加、B03 リファクタリング、B04 テスト作成（mutation 評価）、B05 / B06（B01 に Custom Instructions / Skill を加えた条件比較用）。`agentmeter benchmarks` で一覧。
- `agentmeter run|compare --benchmark Bxx --model <id> --adapter copilot --accept-risk`：Copilot を Execution Guard（内部ネットワーク + allowlist proxy、非 root / read-only、workspace 限定の権限）の下で動かし、隔離された評価コンテナの隠しテストで合否を判定。結果は `agentmeter-results/` に保存。PAT は非表示プロンプトでのみ入力（[PAT の扱い](docs/security/pat-guide.md)）。
- `agentmeter report --latest [--shareable]`：1 ファイルのオフライン HTML レポート。最初の画面は平易な「まとめ」（成功率、成功 1 回あたりのコスト、作業時間）、用語集、日本語 / English 切替。
- `results` / `analyze` / `report --report-format json|csv`（オフライン）、`doctor`、`models`、`smoke`。
- `--adapter mock` と `--plan-only` で、推論なしに計画・パイプラインを確認可能。
- `npm run scan:secrets`：結果フォルダの秘密情報スキャン。`npm run check:pack`：パッケージ内容とインストールの検査。
- `--benchmark all`（または `B01,B04` のような列挙）で複数の課題を 1 回の実験にまとめて実行、`report --last N` で複数の実験を 1 つのレポートにまとめて表示（課題 × モデルの表）。
- 実 Copilot での実測：2026-11-28 のパイロットで 3 モデル（gpt / Claude Sonnet / Claude Haiku）× B01、gpt × B02〜B04。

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
- 利用ガイド：[日本語](docs/guide/ja.md) / [English](docs/guide/en.md)、[SECURITY](SECURITY.md)、[CONTRIBUTING](CONTRIBUTING.md)、[SUPPORT](SUPPORT.md)、[CHANGELOG](CHANGELOG.md)
- 作業規約：[AGENTS.md](AGENTS.md) / 進捗：[PROJECT_STATUS.md](PROJECT_STATUS.md) / 背景：[PROJECT_CONTEXT.md](PROJECT_CONTEXT.md)
- 設計（Handover Package v1.0 からの原本コピー）：[docs/](docs/handover/README.md)
- Bootstrap で新たに決めた事項（提案扱い）：[docs/development/bootstrap-decisions.md](docs/development/bootstrap-decisions.md)

## English

AgentMeter is a local CLI that measures and compares GitHub Copilot models under identical conditions (code quality, time, tokens, cache, cost and agent behaviour). It aims to make measurement conditions and observed facts transparent, not to promote a model or publish an overall ranking.

**Current state (v0.2.0, pre-release):** four benchmarks (B01 bug fix, B02 feature, B03 refactoring, B04 unit tests with mutation scoring), `run` / `compare` with the Copilot adapter inside the Execution Guard (internal network + allowlist proxy, hardened containers, independent evaluator), offline `results` / `analyze` / `report` (single-file HTML with a plain-language summary), `doctor`, `models`, `smoke`, a mock adapter and `--plan-only`. Multi-benchmark runs (`--benchmark all`) and combined reports over several experiments (`report --last N`). Live measurement so far: a 2026-11-28 pilot with three models on B01 and one model on B02–B04. The source is public (2026-11-30); the npm package is `@yutaka-art/agentmeter` and is released only through the gate in [docs/security/release-checklist.md](docs/security/release-checklist.md).

Development requires Node.js 22 or 24: `npm ci && npm run check`. User guide: [docs/guide/en.md](docs/guide/en.md). See also [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md), [SUPPORT.md](SUPPORT.md).

Documentation policy: Japanese is the primary working language for design documents during pre-release; user-facing documentation will be provided in both Japanese and English before any public preview.

## Trademarks / 商標
GitHub and GitHub Copilot are trademarks of GitHub, Inc. Model names belong to their respective owners. AgentMeter is an
independent, unofficial project; it is not affiliated with, sponsored by or endorsed by GitHub, Microsoft or any model
provider. Measured results describe the stated benchmarks and conditions only.

GitHub および GitHub Copilot は GitHub, Inc. の商標です。各モデル名はそれぞれの権利者に帰属します。AgentMeter は独立した非公式プロジェクトで、
GitHub・Microsoft・各モデル提供者とは提携・後援・推奨の関係にありません。計測結果は、記載した課題と条件の下での結果にすぎません。
