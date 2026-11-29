# 実測の段取り表（12/18 登壇用データ、2026-12-03〜12-05 予定）

Owner が自分の PC・自分の PAT で実行する手順。エージェント（AI）は PAT を見ない・入力しない。
各コマンドは Copilot の利用量を消費するので、**段階 1 の結果を確認してから段階 2 に進む**。

## 0. 前提（当日の最初に 1 回）
```powershell
cd C:\Project\GitHub\_Original\agentmeter
npm run check
npm run build:agent-worker
npm run build:evaluator
node dist/cli/index.js doctor --adapter mock
```
- `doctor` がすべて ok であること。PAT は docs/security/pat-guide.md の手順で作る（Copilot Requests: Read のみ、短い期限）。
- 利用量の対応を後で確かめるため、**開始前に GitHub の Copilot 利用状況画面の値を控えておく**（AIU と契約上の上限との関係は AgentMeter では検証していない）。

## 1. モデル選びとパイロット（目安 15〜20 分）
### 1-1 使えるモデルを確認（推論なし）
```powershell
node dist/cli/index.js models --adapter copilot
```
PAT を非表示プロンプトに入力する。表示された中から **3 モデル** を選ぶ。

| 枠 | 選び方 | 理由 |
|---|---|---|
| A | `gpt-6.2-sol` | live B01 で 12/12 PASSED、費用の再計算式も一致を確認済みの基準モデル |
| B | 別ベンダーの主力モデル 1 つ（一覧の名前をそのまま使う） | ベンダー差を見る |
| C | 安価・高速そうなモデル 1 つ | 「高いモデルは本当に必要か」を見る |

`auto` は固定モデル比較に使えないので選ばない。

### 1-2 各モデルの疎通（ツールなしの短い推論、1 モデル 1 回）
```powershell
node dist/cli/index.js smoke --adapter copilot --model <モデルID> --accept-risk
```

### 1-3 各モデルで B01 を 1 回（**CLI 経由の live 実行はこれが初回**）
```powershell
node dist/cli/index.js run --benchmark B01 --model <モデルID> --adapter copilot --accept-risk --require-usage
```
- 3 モデル分を実行し、**出力をそのまま共有**してください。ここで一度止めます。
- PASSED / FAILED のどちらでもよいが、FAILED で「ファイルを一度も編集していない」場合は、モデルではなく AgentMeter 側のツール設定の問題の可能性がある（live B01 の 3〜4 回目と同じ）。原因を確認してから段階 2 に進む。
- 終了後に Copilot 利用状況画面を見て、増えた量を控える（段階 2 の見積もりに使う）。

## 2. 本番の比較（目安 1〜1.5 時間）
4 課題 × 3 モデル × 3 回 = 36 試行。課題ごとに 1 コマンド。
```powershell
node dist/cli/index.js compare --benchmark B01 --model <A> --model <B> --model <C> --trials 3 --require-usage --budget nano_aiu:60000000000 --adapter copilot --accept-risk
node dist/cli/index.js compare --benchmark B02 --model <A> --model <B> --model <C> --trials 3 --require-usage --budget nano_aiu:60000000000 --adapter copilot --accept-risk
node dist/cli/index.js compare --benchmark B03 --model <A> --model <B> --model <C> --trials 3 --require-usage --budget nano_aiu:60000000000 --adapter copilot --accept-risk
node dist/cli/index.js compare --benchmark B04 --model <A> --model <B> --model <C> --trials 3 --require-usage --budget nano_aiu:60000000000 --adapter copilot --accept-risk
```
- 試行の順番はモデル間で交互（balanced）。`--budget` は 1 コマンドあたり 60 AIU で、超えたら次の試行を始めずに止まる（実行中の試行は最後まで走る）。
- 1 コマンドごとに PAT の入力を求められる。途中で止めたいときは Ctrl+C（次の試行を始めずに止まり、それまでの結果は残る）。
- エージェントの制限時間は課題の定義どおり（B01 120 秒、B02〜B04 180 秒）。

全課題が終わったら、4 つの実験を 1 つのレポートにまとめられる（課題 × モデルの表付き）。
```powershell
node dist/cli/index.js report --last 4
node dist/cli/index.js report --last 4 --shareable
```

## 3. 各コマンドの後
```powershell
npm run scan:secrets
node dist/cli/index.js report --latest --report-format html
node dist/cli/index.js report --latest --report-format html --shareable
```
- `scan:secrets` は `0 finding(s)` であること。1 件でも出たら共有をやめて連絡し、PAT を失効する。
- 登壇・共有に使うのは `--shareable` 版（環境情報や理由文を含まない）。
- 共有してほしいもの：コンソール出力、実験 ID（`exp-...`）、`--shareable` の HTML。結果フォルダの生データは共有不要。
- 全部終わったら PAT を失効する。

## 見積もり（不確かさが大きい）
| 項目 | 根拠 | 見込み |
|---|---|---|
| 1 試行の時間 | live B01：agent 14〜15 秒、全体 15 秒前後。B02〜B04 は作業量が多い | 1〜2 分（コンテナ起動・評価を含む） |
| 1 試行の利用量 | live B01（gpt-6.2-sol）：0.92〜1.55 AIU。他モデル・他課題は未測定 | 1〜5 AIU と仮置き |
| 段階 2 合計 | 36 試行 | 時間 40〜70 分、利用量 36〜180 AIU 程度（段階 1 の実測で見直す） |

## うまくいかなかったときの扱い（登壇への影響を小さくする）
- あるモデルだけ AgentMeter 側の理由（ツール名の違いなど）で動かない場合：そのモデルを差し替えるか、2 モデル比較に縮小する。失敗を「モデルの能力」として発表しない。
- 時間・利用量が足りない場合：B01 と B04 の 2 課題に絞る（バグ修正とテスト作成で性質が違い、話として成立する）。
- live がまったく使えない場合：product-vision の縮退方針どおり、live B01（2026-11-26、12/12 PASSED）と mock のデモ、安全設計の説明で構成する。

## 4. 登壇デモ用：Custom Instructions / Skills の効果（2026-11-29 追加）
B01 と、同じ宿題に Custom Instructions を足した B05、Skill を足した B06 を 1 つの実験で比べる（6 試行、10 分前後）。
```powershell
node dist/cli/index.js compare --benchmark B01,B05,B06 --model gpt-6.2-sol --model claude-haiku-5.5 --trials 1 --require-usage --budget nano_aiu:30000000000 --adapter copilot --accept-risk
node dist/cli/index.js report --latest --report-format html
```
- 出力の「By benchmark」と、レポートの「課題ごとの結果」で、合否・時間・クレジットを B01 と比べる。
- Custom Instructions が読み込まれていれば、B05 は入力トークン（＝クレジット）が増える一方、作業時間や試行錯誤が減る可能性がある。逆の結果も「分かったこと」として扱う。


## 5. デモ録画の手順（2026-11-29、20 分版スライドの 11〜15 分）
準備：Docker Desktop を起動、PowerShell の文字を大きく、`cd C:\Project\GitHub\_Original\agentmeter`、`node dist/cli/index.js doctor --adapter mock`（録画しない）。
1. モデルと単価（約 30 秒）：`node dist/cli/index.js models --adapter copilot --pricing`
2. 1 モデルに宿題を解かせる（約 1 分）：`node dist/cli/index.js run --benchmark B01 --model claude-haiku-5.5 --adapter copilot --accept-risk --require-usage`
3. Instructions / Skill の比較（5〜8 分、編集で早送り）：`node dist/cli/index.js compare --benchmark B01,B05,B06 --model gpt-6.2-sol --model claude-haiku-5.5 --trials 1 --require-usage --budget nano_aiu:30000000000 --adapter copilot --accept-risk`
4. レポート（約 1 分）：`node dist/cli/index.js report --latest --report-format html --open` →「まとめ」のカード →「課題ごとの結果」→ English 切替
当日のライブは 1・2 のみ、3・4 は録画。録画後に `npm run scan:secrets`。
