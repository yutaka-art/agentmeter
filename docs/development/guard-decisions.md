# STEP 05-05 Execution Guard — 実装上の判断（提案、正式ADR採番なし）

isolation-policy.md、threat-model.md、Spike 証跡（isolation-spike-results.md）に基づく。05-05 は a〜d に分割（Owner 承認 2026-11-26）。**a〜d がすべて合格するまで live coding は fail closed のまま。**

## 05-05a コンテナのライフサイクルとリソース制限

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| G-1 | `ExecutionGuard` port：`run(request, signal)` / `listManagedContainers()` / `halted`。結果は exit（exited / killed[deadline・aborted・output_limit] / start_failed）、stdout・stderr（上限付き）、cleanup レポート | IMP-054 の deadline / kill / verify / remove を型で表す | 提案 |
| G-2 | コンテナ設定は純粋関数 `buildDockerRunArgs`：`--pull never`、`--network none`、`--read-only`、`--user 1000:1000`、`--cap-drop ALL`、`no-new-privileges`、CPU / memory（swap 追加なし）/ pids / tmpfs(noexec,nosuid,nodev)、`--ipc none`、`--log-driver none`、管理ラベル。mount・env・port 公開・特権・device は引数自体を持たない | isolation-policy の値。秘密が Docker ログ・設定に残らない | 提案 |
| G-3 | agent ロールも 05-05d 完了までは `network none` 以外を型で許さない | allowlist 未実装の間は fail closed | 提案 |
| G-4 | image は digest 固定（`repo@sha256:…`）かローカル image id（`sha256:…`）のみ | supply chain、再現性 | 提案 |
| G-5 | stdin は引数・env に置かず CLI の stdin へ書き込んで閉じる（上限 4 MiB） | PAT を stdin で渡す方針の土台（05-05c） | 提案 |
| G-6 | Docker CLI は `spawn(..., {shell:false})` の引数配列で呼ぶ | シェル注入の排除 | 提案 |
| G-7 | Lifecycle：開始 →（終了 / deadline / abort / 出力上限）→ 必要なら `docker kill -s KILL` → CLI 終了待ち（猶予 10s、超過時はローカル CLI を強制終了）→ `inspect`（Running / OOMKilled / ExitCode を記録）→ 実行中なら再 kill → `rm --force` → `inspect` が「No such object」を返すことで不在確認 | Spike STEP 08 の手順を製品化 | 提案 |
| G-8 | 不在確認できなければ guard は永続的に `halted` となり以降の run を拒否。同時実行は1つのみ | 「停止確認不能なら後続試行を開始しない」 | 提案 |
| G-9 | stdout / stderr は各 1 MiB まで保持し、超過時はコンテナを kill（output exhaustion） | 出力量制限 | 提案 |
| G-10 | 管理ラベル `agentmeter.managed=true` で孤児コンテナを列挙可能にする（doctor / 実行前チェックで使用予定） | 孤児コンテナ対策 | 提案 |
| G-11 | 実 Docker テストは opt-in（`npm run test:docker` / `AGENTMETER_DOCKER_TESTS=1`）。通常の `npm test` は Docker 不要 | CI と開発環境の両立 | 提案 |

### 05-05a 実測（2026-11-26、Windows 11 / Docker Desktop 29.9.3 desktop-linux、Node 24.14.1、image `node@sha256:be979e55…`）
| 項目 | 結果 |
|---|---|
| evaluator：uid/gid 1000、cpu 1、memory 512MiB、swap 0、pids 64、/tmp 128MiB、root read-only、CapEff 0、NoNewPrivs 1、NIC は lo のみ、認証系 env なし、stdin 受け渡し | PASS |
| agent 設計値：cpu 2、memory 1GiB、pids 128、/tmp 256MiB、lo のみ（**Spike では未実測だった値を初測定**） | PASS |
| 無限ループ → deadline 2s で kill → 削除・不在確認 | PASS |
| メモリ枯渇 → exit 137、OOMKilled=true → 削除 | PASS |
| pids 上限 → 子プロセス生成失敗 | PASS |
| /tmp 枯渇 → ENOSPC | PASS |
| 出力洪水 → output_limit で kill、truncated | PASS |
| ローカルにない image → pull せず失敗、残骸なし | PASS |
| テスト後の管理コンテナ残存 0 | PASS |

### 未検証・残存（05-05a 範囲）
- Linux / macOS ホスト、Docker Engine 単体（Desktop 以外）。
- Ctrl+C 時の CLI レベル処理（05-10 で SIGINT → abort へ接続）。
- Docker daemon 自体の停止・応答なし時の挙動（inspect タイムアウトで halted になることは unit test のみ）。
- 子プロセスによる timeout 偽装、fork bomb の長時間挙動（05-15 Security / E2E）。
