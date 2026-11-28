# Project Status — 2026-11-27（STEP 05-15 更新）

| Phase / STEP | 状態 | 根拠・制約 |
|---|---|---|
| 01〜02 構想・要件 | 承認済み | 原文未取得、方針は復元済み |
| 03 Technical PoC v0.1.0 | 完了 | 2 smoke、10 coding PASSED（原始データ一部未取得） |
| 04 System Design | 11/11 承認済み | ADR候補001〜120、12 Epic、17 STEP |
| 05-01 Isolation Technical Spike | 9/9 完了（8実行＋最終判定） | Owner GO承認、一般公開は未承認 |
| 05-02 Project Bootstrap | 実装・検証完了 / Ownerレビュー待ち | v0.2.0基盤。Node 24.14.1 (Windows) で npm ci/typecheck/lint/test 28件/build 成功。Node 22・Linux/macOS 未検証。詳細 docs/development/bootstrap-decisions.md |
| 05-03 Domain / Schema | 完了（Owner承認 2026-11-26） | canonical 型、JSON Schema 2020-12 ×8 + common、Ajv strict validator、意味検証。test 74件（Node 24）。詳細 docs/development/schema-decisions.md |
| 05-04 Adapter | 完了（Owner承認 2026-11-26） | ports、mock adapter（12 behaviours）、contract test、Copilot mapping（証跡ベース、SDK 未導入）、diagnostics、redaction。test 111件（Node 24）。詳細 docs/development/adapter-decisions.md |
| 05-05 Execution Guard | a〜d 完了、実 PAT live check 成功（2026-11-26 Owner 実行） | 05-05d：internal network + 自作 allowlist proxy、迂回テスト全拒否、実 Docker 29件 PASS。05-05c：Agent Worker イメージ（CA + SDK 2.0.1）、stdin のみの認証情報受け渡しと残存 0 を実測。05-05b：検証済み bundle 転送、fd 3 結果経路・nonce・期待テスト照合による独立評価、実 Docker 9件 PASS。05-05a：hardened docker run、Host watchdog（kill→inspect→rm→不在確認、不能なら halted）、実 Docker 8件 PASS。詳細 docs/development/guard-decisions.md。live coding は d まで不可 |
| 05-06 Engine / B01 | 完了 / Ownerレビュー待ち（live B01 PASSED 12/12、2026-11-26） | B01 シナリオ + 校正、不変 plan、Engine（mock end-to-end、実 evaluator end-to-end）。詳細 docs/development/engine-decisions.md |
| 05-07 Persistence / PoC Import | 完了（Owner承認 2026-11-26） | ファイル result store（原子的・不変・安全パス・検証）、Engine の逐次保存。詳細 docs/development/persistence-decisions.md |
| 05-08 Cost Analyzer | 完了（Owner承認 2026-11-27） | reported / recalculated 分離、empirical-normal-v1（per call、BigInt）、照合、coverage、cost per success。詳細 docs/development/cost-decisions.md |
| 05-09 Statistics | 完了（Owner承認 2026-11-27） | 件数・率・coverage・分布・表示状態、summary schema。詳細 docs/development/stats-decisions.md |
| 05-10 CLI | 完了（Owner承認 2026-11-27） | 全 P0 コマンド（report は json / csv、HTML は 05-11）、exit code、--accept-risk、非表示 PAT 入力。詳細 docs/development/cli-decisions.md |
| 05-11 HTML | 完了（Owner承認 2026-11-27） | 1 ファイル・オフライン・CSP・7 画面・shareable・XSS 対策。詳細 docs/development/report-decisions.md |
| 05-12 B02 Feature | 完了（Owner承認 2026-11-27、scenario 1.0.0） | TypeScript fixture（type stripping）、公開4 + hidden 24 = 28 テスト、元 FAIL / reference 28/28 PASS / partial FAIL。未確定点は benchmarks/B02/README.md |
| 05-13 B03 Refactor | 完了（Owner 動作確認 2026-11-27） | 評価用イメージ（TypeScript 6.0.3）、24 テスト（AST 構造確認を含む）、校正 4 件 |
| 05-14 B04 Unit Test | 完了（Owner 動作確認 2026-11-27） | mutation 評価（静的ポリシー、baseline、等価実装 2、mutant 10、critical 4）、校正 7 件。詳細 benchmarks/B04/README.md、engine-decisions E-27〜E-31 |
| 05-15 Security / E2E | 実装・検証完了 / Ownerレビュー待ち | CLI 経由の B01〜B04 E2E、中断、持続的 fork bomb・SIGTERM 無視・常駐子プロセス、Docker daemon 不達時の fail closed、秘密スキャン（`npm run scan:secrets`）、PAT 運用手順。詳細 docs/development/security-acceptance-matrix.md、docs/security/pat-guide.md |
| 05-16 CI / npm | 完了（private repo yutaka-art/agentmeter で CI 全 7 job 成功、2026-11-27） | Win/Linux/macOS × Node 22/24 + Linux Docker job、SHA 固定、Dependabot、pack 内容・install 検査。Node 22/Linux で 232/232。詳細 docs/development/ci-decisions.md |
| レポート改善 | 完了（Owner 了承 2026-11-27、細部は後日調整） | 平易な「まとめ」、用語集、日本語 / English、試験用データ表示。report-decisions H-10〜H-14 |
| 05-17 Release | 棚卸し済み（2026-11-27）/ Owner 判断待ち | 公開ゲート 10 項目：✅3・🟡6・❌1（2026-11-28 更新：P0 完了、文書類・SBOM・イメージ検査、live パイロット完了、リリース手順を準備）。複数課題の実験とまとめレポート（P1 の前倒し）を追加。詳細 docs/development/release-readiness.md。一般公開は未承認。12/18 登壇はローカルデモ + 実測結果を基本線。実測手順 docs/evaluation/live-measurement-plan.md |

## GOの範囲
技術成立性：Docker Linux amd64、SDK起動、明示PATによる認証、30モデル取得、1回の固定モデル推論、独立評価の基本例、cgroup制限、強制停止。実際に本体が実装済みという意味ではない。Agent Workerの外部通信がbridgeだったため、allowlistは未検証。Evaluatorは単純な候補2件であり悪意ある出力偽装対策は未検証。

## 最優先残存課題
| 課題 | 対応 |
|---|---|
| Egress | proxy/allowlist、DNS・直接通信・IPv6・host/metadata等の迂回を検証。live coding前必須 |
| Coding Agent | OSレベルのwrite制限、SDK tool deny、生成コード非実行、秘密の隔離 |
| Transfer | パス・ファイル種類・サイズ・hash検証、停止確認後の転送 |
| Evaluator integrity | ホスト側評価、strict protocol、spoof/malformed/early exit対策、隠し条件の管理 |
| Credentials | 漏洩/残存検証、PAT最小権限、期限、削除、ログsanitization |
| Resource abuse | 枯渇時の停止、出力量制限、異常終了・Ctrl+C、孤児コンテナ |
| Platform | Windows Docker Desktopのみ実測。Linux/macOS等は対応宣言前に検証 |
| Provenance | 元のADR/IMP個別原文、PoC最終ソース/全raw結果、npm名とライセンス確認 |

STDIO環境変数設定で成功したが実際のtransport確認未実施。CA導入後のinprocess再検証未実施。Spikeで得た実装候補はバックログに反映。P0 security release gateは一切免除しない。

## STEP 05-02 結果（2026-11-26）
- 実装先：`C:\Project\GitHub\_Originalgentmeter`（ローカル git、remote なし、未 push、`private: true`）。
- 実施：承認済み layout、strict TS ESM、ESLint（レイヤ境界ルール付き）、node:test、lockfile、最小 CLI（help/version、未実装コマンドは exit 2）。
- 実測：Node v24.14.1 / npm 11.11.0 / Windows 11 で `npm ci` → `npm run check` 成功、compiled CLI の exit 0/2 を確認、`npm pack --dry-run` は dist/LICENSE/README/package.json のみ。
- 未検証：Node 22、Linux/macOS。未実装：SDK adapter、schemas、guard、live benchmark、dashboard。
- Owner確認済み：LICENSE 権利者 yutaka-art、未実装コマンドの exit code 2、dev 依存の npm audit moderate 8件は配布外として了承（11/30以降に更新提案）。

## STEP 05-03 結果（2026-11-26）
- 追加：`src/domain/**`（canonical 型・純粋関数）、`schemas/*.schema.json`（manifest, plan, model/scenario snapshot, trial-result, usage, evaluation, agent-event + common）、`src/infrastructure/storage/schema-validator.ts`（Ajv 2020 strict、kind/schemaVersion 事前検査）、`src/domain/benchmark/consistency.ts`（cross-reference 検証）。
- 本番依存：ajv 8.20.0、ajv-formats 3.0.1（`npm audit --omit=dev` 0件）。npm `files` に `schemas` を追加（private のまま）。
- 実測：Node v24.14.1 / Windows で `npm run check` 成功、test 74件 pass。domain の ajv import が lint で拒否されることを確認。
- 未実装：ファイル保存/原子的書き込み（05-07）、cost/summary schema（05-08/09）、event payload の type 別定義（05-04）。
- Ownerレビュー：S-8 `$id`、S-11 同一モデル重複拒否は推奨案で承認（2026-11-26）。05-04 開始承認済み。

## STEP 05-04 結果（2026-11-26）
- 追加：`src/ports/{agent-adapter,session,clock}`、`src/domain/errors/agent-adapter-error.ts`、`EventRecorder`、`src/infrastructure/mock/`（mock adapter、FixedClock）、`src/infrastructure/copilot/`（SDK event / usage metrics mapping、diagnostics）、`src/infrastructure/telemetry/redact.ts`、`tests/support/adapter-contract.ts`。
- SDK は Host に未導入（案 A、Owner 承認 2026-11-26）。mapping は証跡で確認できた形のみ。
- 実測：Node v24.14.1 / Windows で `npm run check` 成功、test 111件 pass。ネットワーク・live AI・PAT 使用なし。
- 未実装：実 CopilotAgentAdapter、Worker probe、workspace port（05-05 以降）。

## STEP 05-05a 結果（2026-11-26）
- 追加：`src/ports/execution-guard/`、`src/infrastructure/sandbox/{container-policy,command-runner,docker-execution-guard}.ts`、`scripts/run-docker-tests.mjs`（`npm run test:docker`）。
- 実測：unit 125件 pass（Docker 不要）、実 Docker 8件 pass（policy 値、deadline kill、OOM、pids、tmp、出力上限、pull 拒否、残存 0）。agent ロールの資源値を初めて実測。
- PAT・ネットワーク・live AI 使用なし。

## STEP 05-05b 結果（2026-11-26）
- 追加：`src/infrastructure/workspace/{candidate-bundle,safe-tree}.ts`、`src/infrastructure/evaluation/{evaluator-protocol,evaluator-runner}.ts`、`sandbox/evaluator/{harness,reporter}.cjs`。
- 実測：unit 143件（pass 142、Windows で file symlink 作成権限なしのため 1件 skip）、実 Docker 17件 pass（05-05a 8件 + evaluator 9件、順次実行、残存コンテナ 0）。
- 偽装（stdout・/proc・fd 3）、早期終了、無限ループ、harness kill、テスト上書きはいずれも passed にならないことを確認。

## STEP 05-05c 結果（2026-11-26）
- 追加：`sandbox/agent-worker/{Dockerfile,package.json,package-lock.json,worker.mjs}`、`scripts/build-agent-worker.mjs`（`npm run build:agent-worker`）、`tests/docker-agent-worker.test.ts`。
- build 時のみネットワーク使用（Owner 承認）。実 PAT・live AI は未使用（ダミー値のみ）。
- 実測：実 Docker 21件 pass（a 8 + b 9 + c 4）。SDK 稼働中に token が子プロセス env に入る既知リスクを実測で確認（stop 後 0）。
- mapping を SDK 2.0.1 型宣言で照合し更新（reasoningTokens、per-call Nano AIU は copilotUsage.totalNanoAiu）。

## STEP 05-05d 結果（2026-11-26）
- 追加：`sandbox/egress-proxy/proxy.cjs`、`src/infrastructure/sandbox/egress-gateway.ts`、Guard の internal network 対応、`tests/{egress-proxy,docker-egress}.test.ts`。
- 外部通信は proxy コンテナから allowlist 先への TLS と未認証 HEAD のみ（Owner 承認）。PAT・live AI 未使用。
- 実測：unit 153件（pass 152 / skip 1）、実 Docker 29件 pass。allowlist 外・IP リテラル・別ポート・SNI 偽装・平文 HTTP・直接 IPv4/IPv6・metadata・host・DNS はすべて拒否 / 経路なし。
- 残：実 PAT での認証・モデル一覧・推論が allowlist 下で動くかの確認（live、Owner 同意が必要）。

## Live check（2026-11-26、Owner 実行）
- allowlist 下で SDK 認証（token）、30 モデル、`gpt-6.2-sol` のツールなし smoke（requested = observed、応答一致、767350000 Nano AIU）が成立。proxy の deny なし、残存なし。詳細 docs/evidence/live-check-2026-11-26.md。
- live coding は 05-06 の workspace 制限・tool deny・export 実装と mock 確認の後、改めて Owner 同意を得て実施。

## STEP 05-06a/b 結果（2026-11-26）
- 追加：`benchmarks/B01/`、`src/infrastructure/workspace/{scenario-loader,candidate-transfer}.ts`、`src/domain/benchmark/planner.ts`、`src/ports/{workspace,evaluator}/`、`src/application/use-cases/run-experiment.ts`、`src/infrastructure/mock/mock-workspace.ts`、`src/infrastructure/evaluation/container-evaluator.ts`。npm `files` に `benchmarks` を追加。
- 実測：unit 176件（pass 175 / skip 1）、実 Docker 33件 pass（校正3件、engine end-to-end 1件を含む）。ネットワーク・PAT・live AI 未使用。

## STEP 05-06c 結果（2026-11-26）
- 追加：`sandbox/agent-worker/coding.mjs` と worker の coding / coding-selftest モード、`src/infrastructure/copilot/copilot-adapter.ts`、`src/infrastructure/workspace/in-memory-workspace.ts`、`scripts/live-b01.mjs`。
- 実測：unit 183件（pass 182 / skip 1）、実 Docker 34件 pass。live coding は未実施（Owner 同意・実行待ち）。

## Live B01（2026-11-26、Owner 実行 6回）
- 6回目で `gpt-6.2-sol` が Execution Guard 下で B01 を PASSED 12/12（apply_patch で src/tasks.mjs のみ変更、denied / proxy deny なし、1548150000 Nano AIU）。
- 1〜5回目は AgentMeter 側の構成問題の修正過程（比較データに含めない）。詳細 docs/evidence/live-b01-2026-11-26.md。
- 次：05-07 Persistence / PoC Import（Owner 承認後）。

## STEP 05-07 結果（2026-11-26）
- 追加：`src/ports/result-repository/`、`src/infrastructure/storage/{file-result-repository,document-io,poc-importer}.ts`、`src/domain/benchmark/progress.ts`、`schemas/progress.schema.json`、`scripts/import-poc.mjs`。Engine の逐次保存、live-b01 の結果保存。
- schema 変更：progress を新設、trial startedAt / scenario hashes を imported-poc に限り null 可。
- 実測：unit 197件（pass 196 / skip 1）、実 Docker 34件 pass。PoC 原始 JSON（10 試行）は未回収のまま。
