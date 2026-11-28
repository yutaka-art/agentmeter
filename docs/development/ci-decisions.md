# STEP 05-16 CI / npm — 判断記録（2026-11-27、Owner 一任のおすすめ案）

2026-11-27：Owner 承認により private repo `yutaka-art/agentmeter` を作成し push（commit 作成者は GitHub の noreply アドレスに書き換え、内容は不変）。初回 CI（run 45969470560）は全 7 job 成功：Windows / Linux / macOS × Node 22 / 24 で unit 238/238（Windows は 237+1 skip の可能性あり）、`check:pack`・install OK、`npm audit --omit=dev` 0 件、Linux の実 Docker 59/59。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| CI-1 | `.github/workflows/ci.yml`：push(main) / pull_request / 手動。`permissions: contents: read`、`persist-credentials: false`、secret を一切参照しない。`pull_request_target` は使わない | release-checklist の CI 構想（fork に secret なし、read 権限既定） | Owner一任 |
| CI-2 | check job：Windows / Linux / macOS × Node 22 / 24 で `npm ci --ignore-scripts`、typecheck、lint、test、build、`check:pack`。`npm audit --omit=dev --audit-level=high` は公開ゲートまで報告のみ | 対応 OS 宣言前の実測を CI で得る | Owner一任 |
| CI-3 | docker job（Linux のみ）：固定 digest の base を pull、Agent Worker / 評価用イメージを build、`test:docker`（隔離・egress・evaluator・B01〜B04 校正）、最後に managed コンテナ残存 0 を確認。live AI なし | 通常 CI で live AI を使わない | Owner一任 |
| CI-4 | Actions は commit SHA 固定：`actions/checkout` v7.0.1（`3d3c42e5…`、2026-07-17）、`actions/setup-node` v7.1.0（`949feb24…`、2026-10-08）。いずれも公開から 2 週間以上 | supply chain、公開直後の版を避ける | Owner一任 |
| CI-5 | Dependabot（npm ルート / agent-worker / evaluator-image、github-actions、docker）：週次、cooldown 14 日、`@microsoft/copilot-sdk` は ignore（2.0.1 固定、更新は別承認） | 提案のみで自動 merge しない | Owner一任 |
| CI-6 | `scripts/check-pack.mjs`（`npm run check:pack`）：`npm pack --dry-run` の全ファイルを allowlist（package.json, README, LICENSE, dist, benchmarks/Bnn, schemas, sandbox, templates）と denylist（results, reference, zip/tgz, .env, 鍵, .copilot, .npmrc, tests, docs, live スクリプト, log）で検査し、tarball を一時ディレクトリにインストールして `--version` / `--help` / `benchmarks` を実行。publish は一切しない（package は `private: true` のまま） | release-checklist「npm pack/install/CLI動作」 | Owner一任 |
| CI-7 | Execution Guard の kill 猶予タイマーを unref しない（clear する参照付きタイマーに変更） | Node 22 / Linux で、他に待つものがないとき cleanup 途中でイベントループが終わり、テストが cancelled になった。本番でも Docker CLI が応答しない場合に同じことが起こりうる | 修正済み |

## 実測（ローカル）
- Windows 11 / Node 24.14.1：unit 231 pass / 1 skip（Windows 専用の skip）、lint・typecheck・build OK、`check:pack` OK（282 files）、実 Docker 50/50。
- Linux（固定 digest の node 22.23.5 コンテナ、network none、ソースを read-only でコピー）：typecheck・lint・build OK、unit 232/232、`check-pack.mjs`（内容検査のみ）OK。CI-7 修正前は guard の fake docker テスト 6 件が cancelled。
- 未実測：macOS、GitHub Actions 上での実行、Linux 上の実 Docker テスト（Docker Desktop の Linux VM 以外）、install 検査の Linux 実行（オフラインのため未実施）。

## 残課題（05-16 の続き / 05-17）
- CodeQL、SBOM、container scan は Actions の追加導入（SHA 固定）とあわせて別途。
- benchmarks の `calibration/` を package に含めるか（実行時は不要）。現状は含めている。
- GitHub へ push して CI を実走させるには remote 作成と push の承認が必要（一般公開とは別に private repo でも可）。

## 2026-11-28 リリース手順の準備（公開はしない）
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| CI-8 | `.github/workflows/release.yml`：手動起動のみ、既定は dry run、`npm-publish` environment（承認者は Owner がリポジトリ設定で指定）、OIDC（id-token）で provenance 付き publish、npm トークンは保存しない。package.json が `private: true` の間は publish ステップが失敗して止まる | 公開 GO 後すぐ出せる状態にしつつ、誤って公開できない多重の歯止め | 提案 |
