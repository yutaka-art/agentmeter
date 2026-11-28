# STEP 05-10 CLI — 実装上の判断（提案、正式ADR採番なし）

cli-reference.md（ADR 079〜089 の範囲）に基づく。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| L-1 | 実装コマンド：doctor / models / benchmarks / smoke / run / compare / results / analyze / report（json・csv）。init（P1）は未実装として exit 2。report の HTML は 05-11 まで exit 2 | P0 範囲 | 提案 |
| L-2 | 共通オプション：`--format text|json`、`--results-dir`（既定 `./agentmeter-results`）、`--verbose`、`--quiet`、`--no-color`（色は出さないので受け付けるだけ）。`--config` は P1 として exit 2 で拒否 | 設定ファイルの優先順位設計は未着手 | Owner承認済み（2026-11-27） |
| L-3 | JSON モードは stdout に1文書のみ、進捗は stderr | cli-reference | 提案 |
| L-4 | `--adapter` 既定は copilot。copilot で run / compare / smoke を実行するときは毎回 `--accept-risk` 必須（plan-only を除く）。PAT は TTY の非表示入力のみで、引数・環境変数・設定からは受け付けない。TTY がなければ exit 2 | 「live 時 --accept-risk をその都度 CLI で必須」「credentials を config に保存しない」 | 提案 |
| L-5 | run は model 1つ、compare は 2つ以上。trials 既定 run 1 / compare 3（最大20）、strategy 既定 balanced、seed 未指定なら乱数で決めて plan に記録、`--timeout 120`、`--evaluation-timeout 60`、`--budget nano_aiu:N`、`--require-usage`、`--plan-only`（推論なし、discovery のみ） | cli-reference の既定値 | 提案 |
| L-6 | 終了コード：中断理由 cancelled→130、budget→5、model mismatch / unverified→4、設定拒否→2、停止未確認・基盤・保存→3。中断なしの場合、usage 必須で欠損・eligible でない試行があれば 4、全試行 PASSED なら 0、それ以外 1 | exit 表 | Owner承認済み（2026-11-27） |
| L-7 | analyze / report は保存済み結果を検証して読み、issues があれば exit 4 で内容を表示（分析しない）。分析結果は analysis/ に、CSV は reports/summary.csv に保存 | 「results/analyze/report は offline」 | 提案 |
| L-8 | CSV は先頭が `= + - @ TAB CR` のセルに `'` を付け、引用符を二重化（formula injection 対策、AT 16） | dashboard-design | 提案 |
| L-9 | doctor：Node 版、Docker、評価用 / proxy 用の固定 image、Agent Worker image、残存コンテナ / ネットワーク、adapter 診断（copilot は Worker のオフライン probe：証明書・SDK 起動）。認証は PAT が必要なため doctor では行わない（smoke で確認） | 「discovery は Docker なしでも可、コード実行は fail closed」 | 提案 |
| L-10 | Ctrl+C で AbortSignal を発火し、実行中のコンテナを kill / 削除してから exit 130 | 中断時の後片付け | 提案 |
| L-11 | エラー表示は sanitize（PAT 形式・home パスの除去）し、stack trace は出さない | 秘密・パスの漏えい防止 | 提案 |
| L-12 | mock adapter はファイルを編集しないため、`run --adapter mock` の B01 は常に FAILED（exit 1）。パイプライン確認用 | mock の性質 | 提案 |
| L-13 | `--timeout` / `--evaluation-timeout` の既定値を各課題の定義値（B01 120/60 秒、B02〜B04 180/180 秒など）にする。cli-reference の固定既定値（120 / 60）からの変更。指定時はその値を plan と engine の両方に使う | 従来は agent が plan 値（120 秒固定）、評価が課題定義値を使い、plan の記録と実際がずれていた。B02〜B04 は 180 秒前提 | 提案（2026-11-27、実測準備で発見） |

実測：unit 211件（pass 210 / skip 1）、実 Docker 36件 pass（doctor・mock run の end-to-end を含む）。compiled CLI で benchmarks / doctor（mock・copilot）/ results / analyze を確認、残存コンテナ 0。

| L-14 | `--benchmark` に `all` または `B01,B04` のような列挙を許可し、1 回の実験で複数課題を実行。エージェントの制限時間は選んだ課題の最大値（全モデル同じ）、評価の制限時間は課題ごと。1 実験 20 試行の上限は変更しない（4 課題 × 3 モデル × 3 回は課題ごとの compare で行う）。複数課題のときは課題別の表も出力 | 1 コマンドで全課題を試せる。承認済みの試行上限は維持 | 提案（2026-11-28） |
