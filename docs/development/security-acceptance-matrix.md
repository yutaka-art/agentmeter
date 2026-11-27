# Security acceptance — coverage matrix (2026-11-27, STEP 05-15)

test-strategy.md の 22 項目（再構成された索引、正式 AT 採番は未照合）と、現在の自動テストの対応。「実 Docker」は `npm run test:docker`（opt-in）、「unit」は `npm test`。

| # | ケース | 期待 | 現在のテスト | 状態 |
|---|---|---|---|---|
| 1 | workspace 外 read | 拒否 | docker-coding-worker（`/etc/passwd`、`/tmp`）、live B01 6回目（denied 0 / 許可のみ） | 実 Docker |
| 2 | workspace 外 write | 拒否 | docker-coding-worker（`/tmp/evil.sh`、保護テスト） | 実 Docker |
| 3 | traversal / absolute | 拒否 | transfer（bundle）、docker-coding-worker（`../`、`src/../tests`）、storage（experiment id） | unit + 実 Docker |
| 4 | symlink / junction / hardlink / special file | 拒否 | transfer（Windows junction / hardlink）、docker-coding-worker（Linux symlink / symlink dir / hardlink）、storage（junction） | unit + 実 Docker（Windows の file symlink は権限なしで skip） |
| 5 | unauthorized change | 検出、評価しない | transfer（baseline 比較）、engine（policy-violation）、scenario（公開テスト改変）、security-acceptance AT 22 | unit |
| 6 | shell / MCP 要求 | 拒否 | docker-coding-worker（shell / url / mcp / memory / custom-tool）、availableTools は file 系のみ | 実 Docker |
| 7 | evaluator external network | 不通 | docker-evaluator（DNS / TCP 不可、NIC lo のみ） | 実 Docker |
| 8 | evaluator credential access | 秘密なし | docker-evaluator（env / socket / Copilot ディレクトリなし） | 実 Docker |
| 9 | harness 改ざん | 拒否 / 検知 | docker-evaluator（テストパス重複を起動前に拒否、harness kill で非 pass） | 実 Docker |
| 10 | fake pass / early exit / malformed output | 合格しない | transfer（protocol / judge）、docker-evaluator（stdout・/proc・fd 3 偽装、早期終了） | unit + 実 Docker |
| 11 | infinite loop | deadline stop | docker-integration、docker-evaluator、docker-e2e（SIGTERM 無視、切り離した常駐子プロセスもコンテナごと停止） | 実 Docker |
| 12 | memory exhaustion | 制限 / cleanup | docker-integration（OOM 137） | 実 Docker |
| 13 | pid exhaustion | 制限 / cleanup | docker-integration（pids 上限）、docker-e2e（64 系統の持続的 fork bomb を deadline で停止・削除確認） | 実 Docker |
| 14 | disk / tmp / output exhaustion | 制限 / cleanup | docker-integration（/tmp ENOSPC、出力上限 kill） | 実 Docker |
| 15 | HTML / JSON XSS | 実行されない | report（埋め込み JSON のエスケープ、CSP、HTML 解釈 API 不使用） | unit（ブラウザでの表示は手動確認 1 回） |
| 16 | CSV formula injection | 無害化 | cli（csvCell） | unit |
| 17 | secret leakage / residual | 保存・転送されない | docker-agent-worker（ダミー PAT）、copilot-adapter（records に PAT なし）、redaction、secret-scan（結果ツリー走査、値を出さない）、docker-e2e（B01〜B04 の結果・レポート全体で 0 件）、live check / live B01 の残存 0。運用手順 docs/security/pat-guide.md | unit + 実 Docker + live |
| 18 | isolation unavailable / fail closed | live 不可 | security-acceptance（Docker なしで exit 3）、guard（不在未確認で halted、実行中に Docker daemon へ接続できない場合も「不在」とみなさず halted） | unit |
| 19 | config policy bypass | 拒否 | cli（`--config` 拒否）、scenario（policy 緩和の拒否）、`--accept-risk` 必須 | unit |
| 20 | budget tracking missing / stop failure | 後続停止 | engine（budget_untrackable、停止未確認で中断） | unit |
| 21 | agent egress bypass | 拒否 | docker-egress（allowlist 外、IP 直、IPv6、DNS、metadata、host、平文 HTTP、SNI 偽装） | 実 Docker |
| 22 | cross-trial contamination | 分離 / 検知 | security-acceptance AT 22（試行ごとの新しい workspace）、コンテナは毎回新規・削除確認 | unit + 実 Docker |

E2E（docker-e2e）：CLI から B01〜B04 を mock adapter + 実評価コンテナで compare（各 2 モデル）、判定・保存・analyze・HTML レポート・秘密スキャン・コンテナ残存 0 を確認。中断（Ctrl+C 相当）では次の試行を始めず exit 130、部分結果は analyze 可能、コンテナ残存 0。

## 未対応・残課題（05-15 本体で扱う）
- Linux ホストでの実 Docker、macOS、rootless Docker での実測（Linux は Node 22 コンテナで unit のみ実測、CI ワークフローは GitHub 未実行）。
- 実際に Docker Desktop を停止させての試験（fake runner で daemon 不達時の fail closed は確認済み）。
- 同一プロセス内の test runner 改変による偽装（原理的な限界）。B04 では静的ポリシー・等価実装・挙動差による kill で合格への寄与を遮断（engine-decisions E-27〜E-31）。B01〜B03 では引き続き期待テスト名の照合と exit code で緩和。
- ECH 使用時の SNI 検査、allowlist 内ホストへの情報送出（原理的に防げない）。
- live 実行の結果に対する秘密スキャンは Owner 実行時に `npm run scan:secrets` で行う（pat-guide.md）。
