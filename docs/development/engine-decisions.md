# STEP 05-06 Engine / B01 — 実装上の判断（提案、正式ADR採番なし）

benchmark-engine.md（ADR 036〜047 の範囲）、scenario-design.md（ADR 048〜057）、cli-reference.md に基づく。

## 05-06a B01 シナリオ
| # | 判断 | 状態 |
|---|---|---|
| E-1 | `benchmarks/B01/`：fixture（README / `src/tasks.mjs` / 公開テスト2件）は PoC 参考 ZIP から無変更、hidden 受け入れテスト10件は import パスのみ `../src/tasks.mjs` に変更、`prompt.md` は PoC の PROMPT 文字列 | 提案 |
| E-2 | `scenario.json`：allowedPaths `src/tasks.mjs`、readablePaths、evaluationTests、expectedTests（12件の名前）、timeout 120s / 評価 60s、policy（shell / network / MCP / install 禁止、書込は allowedPaths のみ）。P0 では緩めた policy を読み込み時に拒否 | 提案 |
| E-3 | hash：fixture = ファイル一覧（path / sha256 / size）の sha256、prompt = prompt.md、evaluator = 評価テスト一覧 + 期待テスト名、policy = パス・policy・timeout の canonical JSON | 提案 |
| E-4 | 校正ファイル（reference / partial）は `calibration/` に置き、fixture・agent には渡さない | 提案 |
| E-5 | 評価は trusted な fixture のテストと hidden テストを Host から渡し、候補は allowedPaths のファイルだけ | 提案 |

実測（実 evaluator）：元の fixture は FAIL、reference は PASS 12/12、partial（items のみ修正）は FAIL、公開テストの改変は評価前に unauthorized として検出。

## 05-06b Engine
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-6 | `createPlan`（domain、純粋）：configurationId `c01..`、trialId `trial-001..`、最大20試行、auto routing（`auto` / `auto-*` / `fusion` を含む ID）・未知・重複モデル・effort 混在を拒否、作成後 freeze | 不変 plan、固定モデル、effort 条件を揃える | 提案 |
| E-7 | 実行順：balanced（seed で初期順を決め、round ごとに1つずつ rotate）、sequential、round-robin、random（seed で全試行を shuffle）。PRNG は mulberry32 | 決定的・再現可能 | 提案 |
| E-8 | 試行の順序：workspace 作成 → session 作成 → event 購読 → 実行 → 最終 usage（失敗時も取得を試みる）→ session 停止確認 → モデル照合 → export → 転送検証 → 独立評価 → workspace 破棄 | benchmark-engine.md の順序 | 提案 |
| E-9 | 中断（以降の試行は notStarted）：cancel、session / evaluator / workspace の停止・削除が未確認、model mismatch、完了したのに model 未観測、予算到達、予算設定時に費用が追跡不能、session 設定拒否（configuration_error）、基盤エラー | 「停止確認不能なら後続不可」「mismatch は既定 abort」「追跡不能で後続停止」 | 提案 |
| E-10 | 続行：評価 FAIL、timeout / agent error（停止確認済み）。timeout 等でモデルが一度も観測されない試行は eligibility `unverified`（固定モデル比較から除外、ただし attempt として記録） | 「timeout は停止確認できたときのみ続行」。consistency 規則（unverified は eligible 不可）と整合 | 提案・要確認 |
| E-11 | 許可パス外の変更・転送検証失敗は execution `policy_violation`、evaluation `not_evaluated`、eligibility は eligible のまま（モデルの失敗として数える） | 違反は成果物で判定、denied permission 単独では違反にしない | 提案 |
| E-12 | `requireUsage` で usage が missing の試行は eligibility `unverified`（exit 4 相当は 05-10） | cli-reference | 提案 |
| E-13 | 時間：workspace / initialization / agent / usage / evaluation / cleanup / total を monotonic clock で計測。api は SDK 値が来るまで `unsupported` で total に加算しない | 「API は内部時間で加算しない」 | 提案 |
| E-14 | 永続化は 05-07。Engine はメモリ上の canonical records と summary（planned / attempted / notStarted / abortReason）を返す | STEP 分割 | 提案 |
| E-15 | ports 追加：WorkspaceProvider（create / export / destroy）、CandidateTransfer（inspect）、IndependentEvaluator（evaluate）。実装は mock workspace、HostCandidateTransfer、ContainerEvaluator | application は port のみ使用 | 提案 |

実測：unit 176件（pass 175 / skip 1）。mock end-to-end の全文書が schema と consistency を満たす。実 evaluator を使った end-to-end（mock adapter の正答 / 部分修正）で passed 12/12・failed、管理コンテナ残存 0。

## 05-06c live coding の経路
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-16 | Worker coding モード（`sandbox/agent-worker/coding.mjs`）：host の bundle を `/tmp/workspace`（tmpfs）に書き、`workingDirectory` に指定。SDK 終了後に export（link / hardlink / 特殊ファイルは issue として除外、上限 200 件・2MiB） | 書込領域を workspace に限定、停止後に転送 | 提案 |
| E-17 | 権限ハンドラ（`permissions.onRequest`）：`read` は readable / allowed パスかつ workspace 内の実体のみ（live 2回目後：workspace root と対象ファイルの親ディレクトリの一覧も許可、path / resolvedPath の不一致は拒否）、`write` は allowed パスのみ approve-once。shell / url / mcp / memory / custom-tool / hook / extension / workflow 等は全て reject。各判断を event 化 | AT 1〜4・6。SDK permission は OS 境界の代替ではなく多層防御の1つ | 提案 |
| E-18 | `availableTools`：`builtin:view` / `grep` / `glob` / `edit`（SDK runtime 同梱の agent 定義・docs で確認できた名前）、`excludedTools`：`builtin:bash` / `powershell` / `web_fetch` / `create`、`mcp:*`。live 1回目（2026-11-26）で mode "empty" は availableTools の明示が必須と判明し追加。live 3回目で tool 名がモデル依存（`rg` 等）と判明し、runtime の `tools.list({ model })` と file 系ツール名リストの積集合を有効化する方式に変更 | empty mode の要件、最小ツール | 提案・live 再実行で確認 |
| E-24 | coding モードの CopilotClient は `coding-agent` mode（承認済み PoC v0.1.0 の coding 実行と同条件）。empty mode の安全側既定値（telemetry 無効、memory / cross-session store 無効、custom instructions・skills・repository hooks・host git 操作の無効化、agent は local discovery のみ）を session に明示。ツールは引き続き tools.list との積集合の file 系のみ | live 4回目：empty mode では edit が有効でも agent が検索のみで終了。PoC は coding-agent で 10/10 成功 | Owner承認済み（2026-11-26、live B01 6回目で PASSED） |
| E-19 | effort は SDK の対応オプションが未確認のため、明示指定は fail closed（provider default のみ） | 「明示設定非対応なら失敗」 | 提案 |
| E-20 | CopilotAgentAdapter（Host）：各操作ごとに新しい Worker コンテナ + gateway を起動し、終了・削除確認後に結果を使用。export は削除確認後にだけ host の workspace へ反映。export に unsafe な entry があれば `policy_violation` | SDK / PAT を Host に持ち込まない、停止確認後の転送 | 提案 |
| E-21 | proxy の deny は `error` event（origin egress_proxy）として記録 | 迂回の試みを可視化 | 提案 |
| E-22 | model request の start / completed 数は `unsupported`（SDK の requests.count の意味が未検証、A-12） | usage event 数と区別 | 提案 |
| E-23 | live B01 は `scripts/live-b01.mjs --accept-risk`（Owner 実行、非表示 PAT 入力、1モデル1試行、requireUsage true、結果は表示のみ） | live は都度 Owner 同意 | 提案 |

実測：unit 183件（pass 182 / skip 1）、実 Docker 34件 pass（coding 権限の実コンテナ試験を含む：外部 read/write、traversal、symlink / symlink dir、hardlink、shell、URL、MCP、memory、custom tool を拒否し、export から link / hardlink を除外）。

## 未実装（05-07 以降）
- 試行結果の保存（05-07）、集計（05-09）、CLI 接続（05-10）。live B01 の結果は Owner 実行後に evidence として記録する。

## 05-13 B03 Refactoring と評価用イメージ（2026-11-27、Owner 一任のおすすめ案）
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-25 | 評価用イメージ `agentmeter-evaluator:0.2.0-dev`（`sandbox/evaluator-image/`）：固定 digest の node 22 + lockfile で固定した `typescript@6.0.3`（Host の devDependency と同版）を `/opt/agentmeter-evaluator` に配置。実行時は従来どおり network none・秘密なし・非 root・read-only。CLI の evaluator はこのイメージを必須とする（なければ fail closed） | B03 の「TS AST で両経路からの利用確認」には候補側に依存しない信頼されたパーサが必要 | Owner一任（2026-11-27） |
| E-26 | B03：`listTasks` / `countTasks` の重複 filter を `filterTasks` に集約。公開 2 + hidden 回帰 18（`filterTasks` の動的テストを含む）+ AST 構造 4 = 24 テスト。構造テストは exported `filterTasks` が1つ、両関数がそれを呼ぶ、`filterTasks` 外に `.filter(` がないことを確認 | scenario-design B03 | Owner一任（2026-11-27） |

校正（実 evaluator）：元 FAIL、reference 24/24 PASS、partial（count が重複のまま）FAIL、挙動変更（search の大文字小文字区別）FAIL。

## 05-14 B04 Unit Test と mutation 評価（2026-11-27、Owner 一任のおすすめ案）
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-27 | mutation 評価は専用 harness（`sandbox/evaluator/mutation-harness.cjs`、protocol `agentmeter.evaluator-mutation/1`）を評価用イメージ内で実行。原本と mutant / 等価実装は scenario（Host の信頼されたコピー）から渡し、候補からは allowedPaths のテストファイルだけを受け取る。mutant は id なし・位置のみで渡す | 原本の差し替えや mutant の識別を候補側に許さない | Owner一任（2026-11-27） |
| E-28 | 候補テストの静的ポリシー（evaluator イメージの TS パーサ）：import は node:test / node:assert / node:assert/strict / 対象モジュールのみ。process・globalThis・eval・Function・require・import.meta・動的 import・計算プロパティ・ソース参照系プロパティを禁止。違反は failed | fs / process 経由の mutant 判別や結果偽装を事前に遮断 | Owner一任（2026-11-27） |
| E-29 | 等価実装 2 件（E01 / E02）でも baseline と同じ結果を要求。ソース文字列の照合（`String(fn)` 等、静的に塞ぎきれない）で全 mutant を kill する手口を不合格にする | 静的検査の抜けを動的に補う | Owner一任（2026-11-27） |
| E-30 | 判定（Host）：baseline 全 pass・skip 0・1件以上 → 等価実装も同結果 → kill 率 ≥ minKillRate（0.8）かつ critical（M01〜M04）全 kill。kill は「完走・失敗テスト1件以上・exit≠0」のみで、timeout / 不正出力は kill にしない。verdict は passed=kill 数、failed=生存数、total=mutant 数 | scenario-design B04 | Owner一任（2026-11-27） |
| E-31 | 実行単位ごとに 10 秒の timeout（プロセスグループごと kill）。baseline 失敗・等価実装拒否で打ち切り。loader は `(1+等価数+mutant数)×per-run+30s ≤ evaluationTimeoutSeconds` を検査（B04 は 180 秒） | 無限ループするテストでも評価全体が期限内に終わる | Owner一任（2026-11-27） |

校正（実評価用イメージ）：stub（テストなし）FAIL、strong 10/10 PASS、weak FAIL、node:fs 偽装 FAIL（静的）、ソース照合 FAIL（等価実装拒否）、無限ループ FAIL（per-run timeout）、skip FAIL。mock adapter で CLI `run --benchmark B04` が end-to-end に動作（mock は FAILED）。
残課題：mutant がリポジトリ内にあるため公開後は学習混入を排除できない（scenario-design の既知事項）。候補テストの runner 出力偽装は、mutant を kill するには原本・等価実装との挙動差の観測が必要なため合格には寄与しない。

## 2026-11-28 live パイロット後の修正
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-32 | B03 を 1.1.0 に更新：隠しテスト「filterTasks empty filter returns all」は filter を明示して呼ぶ。live の成果物（filter を必須引数にした正しいリファクタリング）を校正ケース `required-filter.ts`（24/24 PASS）として追加 | prompt は `filterTasks(tasks, filter)` とだけ指定しており、filter 省略を要求していない。仕様外の挙動で不合格にしていた（live パイロット、docs/evidence/live-pilot-2026-11-28.md） | 提案（2026-11-28） |

## 2026-11-29 Custom Instructions / Skills の効果測定（Owner 指示：12/18 登壇のデモ用）
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| E-33 | 条件の違いは「別の宿題」として表す：B05 = B01 ＋ `.github/copilot-instructions.md`、B06 = B01 ＋ `.github/skills/list-pagination-review/SKILL.md`。課題・プロンプト・隠しテスト・合格条件は B01 と同じ。scenario.json の任意キー `agentContext`（customInstructions / skills）で指定し、policy hash に含める | plan / 結果の schema を変えずに条件を記録でき、`compare --benchmark B01,B05,B06` の 1 実験で課題 × モデルの表として比べられる | Owner 指示（2026-11-29） |
| E-34 | Agent Worker の createSession：agentContext があるときだけ `instructions.skipCustomInstructions: false`、skills は `{ enabled: true, directories: ['.github/skills'], includedBuiltinSkills: [] }`。それ以外（ツール制限、権限、通信制限、hooks・memory・git 無効）は変更しない。HOME は空の一時ディレクトリのまま | 宿題に同梱した信頼済みファイルだけを読み込ませ、他の条件をそろえる | Owner 指示 |
| E-35 | パス規則の例外：先頭の `.github/` ディレクトリだけ、ドット始まりを許可（host の安全パス、schema の safeRelativePath、worker の workspace 判定・書き出し）。それ以外のドット始まりは従来どおり拒否。`.github` 配下は allowedPaths に入れられない（loader で拒否）ため、AI は読めるが書き換えられない | Custom Instructions / Skills の標準の置き場所が `.github/`。例外を 1 つに限定 | Owner 指示 |

未確認：SDK が実際に instructions / skills を読み込んだことは live でのみ確認できる（入力トークン数の増加で間接確認）。Owner の live 実行で確認する。

2026-11-29 live 確認（exp-20261129044509-multi-fd7355、gpt-6.2-sol / claude-haiku-5.5、各 1 回、6 試行すべて合格）：
- B05：最初の呼び出しの入力トークンが B01 より gpt +130、haiku +199 増加 → Custom Instructions は読み込まれている。
- B06：入力トークンの差は −3 / +1 で、Skill は読み込まれていなかった。原因は、使えるツールを file 系に絞っていたため、Skill を呼び出す built-in の `skill` ツールがモデルに提示されていなかったこと。
| E-36 | skills を有効にする課題（B06）だけ、runtime の built-in `skill` ツールを使えるツールに追加する。shell・web_fetch・task などは引き続き除外 | Skill はモデルが `skill` ツールで呼び出す仕組み。ほかの条件は変えない | 提案（2026-11-29） |

