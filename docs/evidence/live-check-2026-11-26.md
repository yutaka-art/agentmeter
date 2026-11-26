# Live check under the egress allowlist — 2026-11-26 (JST)

Owner が `node scripts/live-check.mjs --accept-risk` を自身の PowerShell で実行し、出力を共有（Owner 実行、PAT は Owner のみが入力。エージェントは値を見ていない）。環境：Windows 11、Docker Desktop 29.9.3（desktop-linux）、Agent Worker `agentmeter-agent-worker:0.2.0-dev`（commit b2f532c 時点のビルド）、SDK 2.0.1。

| 項目 | 結果 |
|---|---|
| Agent コンテナ | exit 0、5664 ms、削除・不在確認済み |
| CA 証明書 / SDK import | 148件 / ok |
| コンテナ env の認証系キー | なし |
| SDK start / stop | ok / ok（エラー配列 0） |
| 認証 | `isAuthenticated: true`、`authType: token`（login は出力しない設計） |
| モデル一覧 | 30件（`auto` を含む。固定モデル比較では使用不可） |
| smoke | `gpt-6.2-sol`、requested = observed、usage event 1、tool start 0、2745 ms、応答一致（"OK"）、disconnect 済み |
| usage（per-call mapping） | input 3050 / cacheRead 0 / cacheWrite 3047 / output 5 / reasoning 0、reported 767350000 Nano AIU |
| usage（getMetrics mapping） | 上と一致、completeness `complete`、inputIncludesCache `true`、warnings なし |
| proxy 判断 | allow：`api.github.com:443`、`api.individual.githubcopilot.com:443`（各2回）。deny なし |
| 残存 | ファイル内の credential 0、stop 後のプロセス env 0、管理コンテナ 0、gateway 後片付け ok |

## 観察と扱い
- 既定 allowlist（G-31）で認証・モデル一覧・推論が成立。実際に使われたのは 2 ホストのみ。Business / Enterprise プランの利用者は別サブドメイン（`*.business` / `*.enterprise.githubcopilot.com`）を使うと公式資料にあるため、wildcard は維持する。
- 経験則の費用式（cost-analyzer.md）を per-call 区分で当てると、uncachedInput = 3050 − 0 − 3047 = 3 として `(3×200 + 0×10 + 3047×250 + 5×1000) × 1000 = 767350000` となり、報告値と一致。**データ点が1つ増えただけであり、一般的な公式料金式とは断定しない。**
- STEP 05-01 の smoke（input 3052 / output 5、2780 ms、Nano AIU 未取得）とは条件差（proxy 経由、SDK 設定）があり、時間差を proxy のオーバーヘッドと断定しない。
- 推奨：Owner は使用した PAT を失効する。
