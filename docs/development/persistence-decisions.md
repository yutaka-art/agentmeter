# STEP 05-07 Persistence / PoC Import — 実装上の判断（提案、正式ADR採番なし）

data-model.md（ADR 058〜067 の範囲）に基づく。

## 05-07a 結果の保存
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| P-1 | レイアウト：`<results>/<experiment-id>/{manifest.json, plan.json, progress.json, snapshots/{models,scenarios}.json, trials/<trial-id>/{result.json, usage.json, evaluation.json, events.jsonl, permissions.jsonl, artifacts/…}}`。analysis / reports は 05-08〜11 | data-model.md の配置 | 提案 |
| P-2 | 原子的書き込み：同一ディレクトリに排他作成した一時ファイルへ書き、fsync、rename。immutable（plan / snapshots / trial 文書 / artifacts / events）は既存なら拒否、mutable（manifest / progress）は置換 | 「plan/snapshot/final trial は不変、progress/manifest は更新可」「原子的書き込み」 | 提案 |
| P-3 | trial は artifacts → events → usage → evaluation → result の順で書き、`result.json` の存在を「完了」の印とする。result.json のない trial ディレクトリは読み込み時に `trial_unreadable` として報告 | 中断時の部分結果の識別 | 提案 |
| P-4 | experiment ディレクトリは非再帰 mkdir で作成し、既存なら `experiment_exists`。各パス要素は実ディレクトリであること（symlink / junction 拒否）を確認しながら作成・読み込み | 安全相対 path、既存結果の保護 | 提案 |
| P-5 | Windows 予約名（CON / PRN / AUX / NUL / COM0-9 / LPT0-9、拡張子付きも）を全プラットフォームで拒否 | 結果の可搬性、S-6 の残課題 | 提案 |
| P-6 | 文書は `JSON.stringify(doc, null, 2) + "\n"` で直列化。plan の snapshot 参照の sha256 はこの直列化に対して計算し、作成時と読込時に照合 | 決定的なハッシュ | 提案 |
| P-7 | 全文書を書き込み前・読み込み後に schema 検証、読み込み時は cross-reference 検証と artifact hash 照合も行い、問題は issues として返す（schema 不正の manifest / plan は例外） | data-model「意味上の cross-reference 検証」 | 提案 |
| P-8 | `progress.json` の schema を新設（kind `agentmeter.progress`、status、plannedTrials、completedTrialIds、abortReason） | data-model に progress.json があるが schema 未定義だった | 提案 |
| P-9 | artifacts は許可パスの候補ファイルのみ保存し、result.artifacts に `artifacts/<path>` / sha256 / size を記録 | 成果物の追跡 | 提案 |
| P-10 | Engine は repository があれば開始時に experiment を作成、試行ごとに保存と progress 更新、終了時に manifest を確定。作成失敗時は試行を始めない。保存失敗は `persistence_error` で中断 | 「部分結果保存は P0」「persistence 異常は abort」 | 提案 |
| P-11 | 一覧は有効な manifest（incomplete を含む）を createdAt の新しい順に返し、読めない ID は `invalid` に分ける | cli-reference「latest は有効 manifest（incomplete 含む）」 | 提案 |
| P-12 | `scripts/live-b01.mjs` は結果を `agentmeter-results/<id>/` に保存（.gitignore 済み）し、再読込の issues を表示 | live 結果の証跡化 | 提案 |

実測：unit 192件（pass 191 / skip 1）、実 Docker 34件 pass。保存→読込の往復一致、部分結果、上書き拒否、snapshot 参照不一致、改ざん検出、中断された trial、schema 不正、junction 拒否、予約名、保存失敗時の中断を確認。

## 05-07b PoC 結果の取り込み
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| P-13 | 入力は参考 PoC v0.1.0 `src/cli.ts` が書く形式（manifest.json、models.json、`trial-<round>-<sequence>/`）。対象は `run` / `compare`（coding B01）のみ、`smoke` は拒否 | 現存する形式の証跡（参考 ZIP、log-01） | 提案 |
| P-14 | experimentId は `poc-<元のディレクトリ名を安全化>`、origin `imported-poc`、agentmeterVersion `0.1.0` | 出典の明示 | 提案 |
| P-15 | plan は PoC のループ順（round ごとにモデル順）から `round-robin`・seed null で再構成、evaluationTimeoutSeconds は PoC の evaluate() の 15 秒 | PoC ソースに記録された条件のみ | 提案 |
| P-16 | PoC の verdict（Host の TAP 集計判定）は再判定せず、reason に「imported from PoC v0.1.0 … not re-evaluated」と記録。evaluation.json は作らない（protocol / テスト数を捏造しない） | 「旧 TAP 判定だけの合格判定は禁止」は本体の評価に対する規定。取り込みでは出典を明示 | Owner承認済み（2026-11-26） |
| P-17 | 状態の対応：PASSED/FAILED→completed + passed/failed、FAILED かつ evaluation.log なし→policy_violation、TIMEOUT→timeout、ERROR（evaluation.log あり）→evaluation error、ERROR→error、MODEL_MISMATCH→excluded、MODEL_UNVERIFIED→unverified | PoC の分岐（cli.ts runOne）と一致 | 提案 |
| P-18 | usage は usage.json（getMetrics）を本体の mapping で変換、usage event 数は PoC の usageCalls、tool start は toolCalls、model request 数は unsupported。PoC events の `cost`（倍率）は Nano AIU にしない | A-11 / A-12 と同じ扱い | 提案 |
| P-19 | 時刻：trial の startedAt は usage.json の sessionStartTime（なければ null）、completedAt は null、agent 時間は PoC の durationMs、api は totalApiDurationMs、その他は not_collected | 記録のない時刻を作らない | 提案 |
| P-20 | schema の変更：trial `timing.startedAt` を nullable、scenario `hashes.*` を nullable。いずれも imported-poc 以外では null を cross-reference 検証で拒否 | PoC が記録していない値を null で表現するため（S-13 の改訂） | Owner承認済み（2026-11-26） |
| P-21 | scenario の hash：fixture は PoC manifest の fixture ハッシュ表の canonical JSON の sha256、prompt は PoC の promptHash、evaluator / policy は null | 記録された値のみ | 提案 |
| P-22 | environment.arch は PoC 未記録のため `"unknown"`（警告を出力） | schema 上必須の文字列 | 提案 |
| P-23 | 取り込みは `scripts/import-poc.mjs <dir>`。読み取りは lstat で link / hardlink / 特殊ファイルを拒否、1ファイル 16MiB 上限 | オフライン、安全な読み取り | 提案 |

実測：unit 197件（pass 196 / skip 1）。log-01 の usage.json / result.json を使った取り込みが schema・consistency を満たし、repository への保存→再読込で issues 0。PoC の原始 JSON（10 coding 試行分）は未回収のため、実データの一括取り込みは原本回収後に実施。
