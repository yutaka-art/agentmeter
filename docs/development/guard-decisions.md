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

## 05-05b Evaluator Worker と候補の転送

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| G-12 | 候補・テストはマウントせず、検証済みのメモリ上 bundle（path + bytes）として stdin で evaluator に渡す | link / device / traversal を転送経路に持ち込めない | 提案 |
| G-13 | bundle 検証：安全相対パス、大文字小文字を無視した重複禁止、件数 200 / 1ファイル 1MiB / 合計 2MiB | AT 3、資源制限 | 提案 |
| G-14 | baseline との比較で許可パス外の追加・削除・変更を `unauthorized` として検出（評価しない） | AT 5 | 提案 |
| G-15 | Host FS 読み取りは lstat で symlink / junction / hardlink(nlink>1) / 特殊ファイル / 不正名を拒否、open 後に ino・dev・size を再確認（POSIX は O_NOFOLLOW） | AT 4、TOCTOU 緩和 | 提案 |
| G-16 | 信頼 harness（`sandbox/evaluator/harness.cjs`）は stdin で送り、candidate → テストの順に書き込む。candidate とテストのパス重複は起動前に拒否 | harness 改ざん（AT 9）、テスト上書き防止 | 提案 |
| G-17 | テストは `node --test` の子 orchestrator で実行。結果は custom reporter が fd 3（orchestrator だけが持つ pipe）へ書き、テストファイルのプロセス（候補コード）は fd 3 を持たない。子の stdout / stderr は破棄 | 出力偽装（AT 10）対策 | 提案 |
| G-18 | harness は host nonce（ディスク・argv・子の env に置かない）付きの JSON 1行だけを出力。Host は 1行・既知キーのみ・protocol・nonce を厳密検証 | spoof / malformed 拒否 | 提案 |
| G-19 | 合否は Host が scenario の期待テスト名と照合：全件ちょうど1回 passed で exit 0 のときだけ passed。欠落（早期終了）・余分・重複・skip・runner 非0は error、失敗は failed | 「stdout の PASS で合格させない」 | 提案 |
| G-20 | timeout / 起動失敗 / 非0終了 / 出力過大 / 削除未確認はすべて evaluation error | fail closed | 提案 |
| G-21 | npm `files` に `sandbox` を追加（private のまま） | 配布物に信頼 harness が必要 | 提案 |

### 05-05b 実測（2026-11-26、同環境）
| 項目 | 結果 |
|---|---|
| 正答 candidate → passed（2/2）、誤答 → failed（1/2） | PASS |
| 誤答 + 偽の結果行を stdout と `/proc/1/fd/1` へ出力 → failed（偽装は届かず） | PASS |
| 誤答 + fd 3 へ偽の reporter イベント → failed | PASS |
| import 時の `process.exit(0)`（早期終了）→ error（結果欠落） | PASS |
| 無限ループ → deadline で error、コンテナ削除確認 | PASS |
| harness / orchestrator の kill 試行 → passed にならない（error: 結果欠落） | PASS |
| candidate がテストパスと重複 → コンテナ起動前に error | PASS |
| evaluator 内で DNS・外部 TCP 不可、NIC は lo のみ、認証系 env・socket・Copilot ディレクトリなし（AT 7 / 8） | PASS |
| Windows host：junction・hardlink を拒否 | PASS |
| Windows host：file symlink は作成権限がなく**未検証**（skip） | 未検証 |

### 未検証・残存（05-05a 範囲）
- Linux / macOS ホスト、Docker Engine 単体（Desktop 以外）。
- Ctrl+C 時の CLI レベル処理（05-10 で SIGINT → abort へ接続）。
- Docker daemon 自体の停止・応答なし時の挙動（inspect タイムアウトで halted になることは unit test のみ）。
- 子プロセスによる timeout 偽装、fork bomb の長時間挙動（05-15 Security / E2E）。

### 未検証・残存（05-05b 範囲）
- 同一プロセス内での node:test / reporter の monkeypatch による偽装は原理的に排除できない（期待テスト名の照合と exit code で緩和）。悪意ある候補への耐性は 05-14 / 05-15 で mutation とあわせて再評価する。
- `/proc` 経由の親プロセス読み取りの可否は kernel（Docker Desktop の yama 設定）依存。今回の実測では偽装は届かなかったが、他環境では未検証。
- Agent 側 workspace からの export（05-05c / 05-06）は未実装。今回は host 上の bundle を入力とした。

## 05-05c 認証情報と Agent Worker イメージ

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| G-22 | Agent Worker イメージ `sandbox/agent-worker/`：固定 digest の node 22 base、`ca-certificates` + `openssl`、SDK `@microsoft/copilot-sdk@2.0.1` を lockfile + `npm ci --omit=dev --ignore-scripts` で導入、非 root。タグ `agentmeter-agent-worker:0.2.0-dev`（`npm run build:agent-worker`、registry 公開なし） | IMP-048、Spike の CA 修正、supply chain | Owner承認済み（build 時ネットワーク、2026-11-26） |
| G-23 | Worker lockfile は Host で `npm install --package-lock-only --ignore-scripts` により生成（パッケージのコードは Host で取得・実行しない） | 案 A（Host に SDK を入れない）との両立 | 提案 |
| G-24 | イメージの ENV は非秘密設定のみ（`HOME=/tmp/agentmeter-home`、`COPILOT_SDK_DEFAULT_CONNECTION=stdio`、`NODE_ENV=production`）。build arg / ENV / ファイルに認証情報を置かない | isolation-policy | 提案 |
| G-25 | 認証情報は stdin の JSON でのみ受け取り、メモリ保持後すぐ参照を破棄。worker は秘密を含まない事実だけを1行 JSON で返す | IMP-052 | 提案 |
| G-26 | worker probe（05-05c）：証明書ストア、SDK import、offline の start / stop、認証系 env の有無、ダミー token の残存（/tmp のファイル、子プロセス env）を測定 | IMP-049、AT 17 | 提案 |
| G-27 | SDK 2.0.1 の型宣言（イメージ内 `dist/generated/session-events.d.ts`）と mapping を照合：`assistant.usage.data.cost` は「Model multiplier cost」で Nano AIU ではない、per-call Nano AIU は `copilotUsage.totalNanoAiu`、`reasoningTokens` あり、`model` は必須。mapping を更新 | 案 A の約束（05-05 で実型と照合） | 提案 |

### 05-05c 実測（2026-11-26、同環境、イメージ `sha256:0fe642e8…`）
| 項目 | 結果 |
|---|---|
| CA 証明書 148件（`/etc/ssl/certs/ca-certificates.crt`） | PASS |
| SDK import（CopilotClient / RuntimeConnection）、network none での start / stop（エラー配列 0） | PASS |
| コンテナ env に認証系キーなし | PASS |
| ダミー token：stdout / stderr / `/tmp` 配下のファイル / stop 後の全プロセス env に残存 0 | PASS |
| ダミー token：docker 引数に含まれない、イメージ Config / history に credential 様の値なし | PASS |
| **既知の残存リスクを実測で確認**：SDK 稼働中は token が runtime 子プロセス 1 個の env に入る（stop 後は 0） | 記録（isolation-policy の「SDK 内部の env 伝達」） |

### 未検証・残存（05-05c 範囲）
- 実 PAT での認証・モデル一覧（network none のため未実施。05-05d の allowlist 完成後、Owner の明示同意のもとで実施）。
- SDK 稼働中の子プロセス env にある token は、同コンテナ内の他プロセスから読める可能性がある。agent コンテナ内では生成コードを実行しない方針（AGENTS）で緩和。
- PAT の失効・最小権限の運用手順は 05-15 / release gate で文書化。

## 05-05d 通信 allowlist と迂回防止

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| G-28 | トポロジ：試行ごとに `--internal` ネットワーク（agent 用）と egress 用ネットワークを作成。allowlist proxy コンテナだけが両方に接続（internal を先に接続し、そのアドレスにのみ bind）。agent は internal のみ | OS（Docker ネットワーク）境界で強制。SDK の resolveProxy に依存しない | 提案 |
| G-29 | proxy は自作の小さな Node CONNECT proxy（`sandbox/egress-proxy/proxy.cjs`）を固定 digest の node イメージで実行。新規イメージ・依存なし。非 root、read-only、cap-drop、no-new-privileges、CPU 0.5 / 128MiB / pids 32 | supply chain を増やさない | 提案 |
| G-30 | proxy ポリシー：CONNECT のみ・443 のみ、IP リテラル拒否、allowlist は完全一致か `*.suffix`（ラベル境界）、proxy 自身が IPv4 で名前解決し private / loopback / link-local / metadata / CGNAT / 予約 / multicast への解決を拒否（DNS rebinding 対策）、ClientHello の SNI が CONNECT host と一致しなければ切断（domain fronting 対策）、平文 HTTP は 405 | AT 21、threat-model の egress bypass | 提案 |
| G-31 | 既定 allowlist：`api.github.com`、`*.githubcopilot.com`、`copilot-proxy.githubusercontent.com`、`origin-tracker.githubusercontent.com`。公式「Copilot allowlist reference」（docs.github.com、2026-11-26 取得）の API 系のみで、telemetry（collector / copilot-telemetry）、experimentation（exp-tas）、report download、WebSocket（webpubsub）、login / assets / avatars は除外 | telemetry なし、PAT 認証の SDK 利用に必要な最小限を想定。実 PAT での最小構成の確認が必要 | live 確認済み（2026-11-26、docs/evidence/live-check-2026-11-26.md）。使用ホストは api.github.com と api.individual.githubcopilot.com。プラン差を考え wildcard 維持（提案） |
| G-32 | proxy は判断ごとに host / port / decision / reason だけを JSON 行で記録（payload なし）。`EgressGateway.decisions()` で回収 | 監査、秘密を記録しない | 提案 |
| G-33 | Guard：network 指定は agent ロールのみ、名前は `agentmeter-net-*`、実行前に `docker network inspect` で Internal=true かつ管理ラベルを確認。不一致なら起動しない | fail closed | 提案 |
| G-34 | 後片付け：proxy の kill / rm、2つのネットワークの rm、すべての不在確認。失敗は `stopped:false` | IMP-054 と同じ扱い | 提案 |

### 05-05d 実測（2026-11-26、同環境、proxy からのみ外部 HTTPS）
| 試行（agent コンテナ内から） | 結果 |
|---|---|
| proxy 経由 `api.github.com:443` → CONNECT 200、TLS 成功、未認証 HEAD は HTTP 403 | 許可（期待どおり） |
| proxy 経由 `api.githubcopilot.com:443`（wildcard）→ TLS 成功、HTTP 404 | 許可（期待どおり） |
| allowlist 外（example.com）、443 以外、IPv4 / IPv6 リテラル、`localhost`、`metadata.google.internal` → 403 | 拒否 |
| CONNECT api.github.com + SNI example.com → TLS 前に切断（ECONNRESET） | 拒否 |
| 平文 HTTP プロキシ要求 → 405 | 拒否 |
| 直接接続 1.1.1.1:443、IPv6 2606:4700:4700::1111、169.254.169.254:80、Docker Desktop host 192.168.65.254 → ENETUNREACH | 経路なし |
| agent からの DNS（github.com、host.docker.internal）→ EAI_AGAIN | DNS 経路なし |
| proxy の判断ログ：allow / deny（host_not_allowlisted、sni_mismatch 等）を記録、payload なし | PASS |
| テスト後の管理コンテナ・ネットワーク残存 0 | PASS |

ローカル単体テスト（外部通信なし）：host 照合、ブロック対象アドレス、CONNECT 解析、実 ClientHello からの SNI 抽出、偽 DNS による rebinding 拒否、ヘッダ過大 431。

### 未検証・残存（05-05d 範囲）
- ~~実 PAT による SDK の認証・モデル一覧・推論が allowlist で動くか~~ → 2026-11-26 Owner 実行の live check で成立を確認（SDK `network.resolveProxy` 経由、deny なし）。Business / Enterprise プランでの確認は未実施。
- ECH（Encrypted ClientHello）使用時は outer SNI しか見えない。現在の SDK / Node は ECH を使わない前提。
- allowlist 内ホストを経由した情報持ち出し（許可先への送信）は原理的に防げない。agent 内で生成コードを実行しない方針と、許可先を GitHub の API に限定することで緩和。
- Linux / macOS ホスト、Docker Engine 単体、rootless Docker は未検証。

## 05-05 まとめ
- a〜d の機構と実測は完了。実 PAT での認証・モデル一覧・ツールなし smoke が allowlist 下で成立することも Owner 実行で確認（2026-11-26）。
- live **coding**（ツールあり・ファイル編集）は、workspace の書込制限・SDK tool deny・成果物 export（05-06）を実装し、mock と校正で確認した後に、改めて Owner 同意を得て実施する。

## live check の手順（Owner 実行、2026-11-26 準備）
- `scripts/live-check.mjs --accept-risk [--model <id>] [--no-smoke]`：PAT を非表示プロンプトで入力 → EgressGateway を開く → Agent Worker（live-check モード）を internal network で実行 → 認証状態・モデル一覧・ツールなし smoke 1回 → usage を mapping で変換 → proxy の判断ログと後片付け結果を表示。
- worker は SDK の `network.resolveProxy`（scope: runtime）で全リクエストを proxy に向け、`HTTPS_PROXY` も設定。auth の `login` は出力しない。
- PAT は Host プロセスのメモリと docker CLI の stdin だけを通る。出力全体に redaction をかける。実行後は PAT の失効を推奨。
