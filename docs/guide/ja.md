# AgentMeter 利用ガイド（日本語）

AgentMeter は、GitHub Copilot の複数モデルに**同じ課題を同じ条件で**解かせ、成功率・利用量（コスト）・時間を並べて比べるためのローカル CLI です。
合否は AI の自己申告ではなく、隔離された評価コンテナの隠しテストで判定します。総合ランキングは付けません。

> 非公式ツールです（GitHub / Microsoft とは無関係）。public preview（v0.2.0）です。

## 1. 準備
| 必要なもの | 確認方法 |
|---|---|
| Node.js 22 または 24 | `node --version` |
| Docker（Windows / macOS は Docker Desktop） | `docker version` |
| GitHub Copilot が使えるアカウントと Fine-grained PAT（Copilot Requests: Read のみ） | [PAT の扱い](../security/pat-guide.md) |

```sh
npm ci
npm run build
npm run build:agent-worker   # Copilot を動かすコンテナ（SDK 2.0.1 入り）
npm run build:evaluator      # 採点用コンテナ（ネットワークなし）
node dist/cli/index.js doctor --adapter mock
```
`doctor` の項目がすべて ok なら準備完了です。以下 `agentmeter` は `node dist/cli/index.js` と読み替えてください。

clone せずに npm からインストールする場合（コンテナの元ファイルはパッケージの `sandbox/` に入っています）：
```sh
npm install -g @yutaka-art/agentmeter
cd "$(npm root -g)/@yutaka-art/agentmeter"
docker build --pull=false -t agentmeter-agent-worker:0.2.0-dev sandbox/agent-worker
docker build --pull=false -t agentmeter-evaluator:0.2.0-dev sandbox/evaluator-image
agentmeter doctor --adapter mock
```

## 2. まず推論なしで試す
```sh
agentmeter benchmarks                                      # 課題の一覧（B01〜B04）
agentmeter compare --benchmark B01 --model mock-model-a --model mock-model-b --adapter mock
agentmeter report --latest --report-format html            # 表示されたファイルをブラウザで開く
agentmeter compare --benchmark all --model mock-model-a --model mock-model-b --adapter mock --trials 1   # 4 課題をまとめて
agentmeter report --last 2                                 # 直近 2 件の実験を 1 つのレポートに
```
`--adapter mock` は推論をしない模擬 AI です。ファイルを直さないので結果は FAILED になり、レポートには「試験用データ」と表示されます。

## 3. 本物のモデルで比べる
```sh
agentmeter models --adapter copilot --pricing              # 使えるモデルと公開価格（推論なし）
agentmeter run --benchmark B01 --model <モデルID> --adapter copilot --accept-risk --require-usage
agentmeter compare --benchmark B01 --model <A> --model <B> --trials 3 --adapter copilot --accept-risk --require-usage --budget nano_aiu:60000000000
```
- PAT はコマンドごとに非表示の入力欄で聞かれます。引数・環境変数・設定ファイルからは受け付けません。
- `--accept-risk` は「Copilot の利用量を消費し、AI にコードを書かせる」ことへの同意で、毎回必要です。
- `--budget` を超えると次の試行を始めずに止まります（実行中の試行は最後まで走ります）。
- Ctrl+C で止めると、次の試行を始めずに終了し、それまでの結果は残ります。
- 本番の計測手順の例：[実測の段取り表](../evaluation/live-measurement-plan.md)

## 4. 課題（ベンチマーク）
| ID | 種類 | 内容 | 合格条件 |
|---|---|---|---|
| B01 | バグ修正 | 絞り込みとページ分割が組み合わさると結果がずれる不具合を直す | 隠しテスト 12 件すべて合格、許可されたファイル以外の変更なし |
| B02 | 機能追加 | TypeScript の一覧機能に安定ソートを追加する | 28 件すべて合格 |
| B03 | リファクタリング | 重複した絞り込み処理を 1 つの関数にまとめる | 挙動テストと構文木の構造テスト 24 件すべて合格 |
| B04 | テスト作成 | 正しい実装に対する単体テストを書く | 正しい実装で全テスト合格、隠した不具合版 10 件の 8 割以上（重要な 4 件は必須）を検出 |

## 5. 結果の見方
- `agentmeter results`：保存した実験の一覧。`agentmeter analyze --latest`：集計の再計算。
- HTML レポートの最初の「まとめ」画面に、モデルごとの**成功率（n 回中 m 回）**、**成功 1 回あたりのコスト**、**作業時間の中央値**が出ます。用語は「用語集」を参照してください。
- コストの種類は 3 つあり、混ぜずに表示します。
  - **報告値**：GitHub Copilot が報告した利用量（Nano AIU / AIU）。成功あたりコストと予算はこれを使います。
  - **再計算値**：検証済みの経験則でトークン数から計算した値（照合用）。
  - **推定値**：実行時に取得した価格表から計算した参考値。
  金額には換算しません。
- 共有するときは `report --shareable`（環境情報や理由文を含めない）を使い、事前に `npm run scan:secrets` を実行してください。

## 6. 終了コード
| コード | 意味 |
|---|---|
| 0 | すべて成功 |
| 1 | 課題の失敗・時間切れ・禁止された変更 |
| 2 | 設定・引数の誤り |
| 3 | Docker・認証・隔離・保存の問題 |
| 4 | 指定と違うモデルが動いた／確認できない／必須の利用量が取れない |
| 5 | 予算で停止 |
| 130 | Ctrl+C |

## 7. 安全のための仕組み（要点）
- AI が書いたコードは、あなたの PC では実行しません。すべてコンテナの中で動き、終了後に削除を確認します。確認できなければ以降の試行を止めます。
- Copilot を動かすコンテナは、GitHub / Copilot の API ホスト（443 番）以外へ通信できません。採点コンテナはネットワークも秘密情報も持ちません。
- 詳細：[SECURITY.md](../../SECURITY.md)、[隔離方針](../security/isolation-policy.md)

## 8. うまくいかないとき
| 症状 | 対処 |
|---|---|
| exit 3、Docker が見つからない | Docker Desktop を起動し `agentmeter doctor` |
| イメージがない | `npm run build:agent-worker` / `npm run build:evaluator` |
| モデルが一覧にない | `agentmeter models --adapter copilot` の ID をそのまま使う（`auto` は比較に使えません） |
| FAILED でファイルが一度も編集されていない | モデル固有のツール名の問題の可能性。出力を添えて報告してください |
