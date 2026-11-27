# PAT の扱い（live 実行の前後に Owner が行うこと）

AgentMeter の live 実行（`run` / `compare` / `smoke` の copilot adapter、`scripts/live-*.mjs`）は GitHub の PAT を必要とする。
承認済み方針は isolation-policy.md。本書はその運用手順をまとめたもので、新しい方針は含まない。

## 作成
- 種類：Fine-grained personal access token。
- 権限：**Copilot Requests: Read のみ**（Spike と live check / live B01 で使用・動作確認済み。他の権限は付けない）。
- Repository access：付与しない（Public repositories のみ、または None）。組織リソースへのアクセスも付けない。
- 有効期限：実行する日だけをまたぐ短い期間（例：7 日）。
- 名前：用途が分かる名前（例：`agentmeter-live-2026-12`）。組織名・業務情報は入れない。

## 入力
- PAT は非表示プロンプトで本人が入力する。コマンド引数、環境変数、設定ファイル、`.env`、シェル履歴には置かない（CLI はそれらからは受け付けない）。
- AgentMeter は PAT を Agent Worker コンテナへ stdin でだけ渡す。Docker の引数・環境変数・イメージ・ログ・結果ファイルには入らない（docker-agent-worker テストと live check の残存確認で実測）。
- 既知の残存リスク：コンテナ内の SDK 子プロセスの環境には実行中だけ現れる（isolation-policy.md）。コンテナは実行後に削除を確認する。

## 実行後
1. `npm run scan:secrets`（既定で `./agentmeter-results` を走査）を実行し、`0 finding(s)` であることを確認する。値は表示されず、ファイル・行・種類だけが出る。
2. 共有する HTML は `report --shareable` で作る（環境情報・理由文・イベント内容を含めない）。
3. 計測期間が終わったら PAT を失効する：GitHub → Settings → Developer settings → Personal access tokens → Fine-grained tokens → 対象を Delete。
4. 万一 PAT が結果・ログ・画面共有・チャットに出た場合は、ただちに失効して作り直す（削除だけでは足りない）。

## やらないこと
- PAT をエージェント（AI）やチャットに貼らない。AgentMeter の開発作業でも、PAT を入力するのは常に Owner 本人。
- 失効していない PAT を含む可能性のあるファイルを共有・commit しない（`.gitignore` で `agentmeter-results/` と `.env*` を除外済み）。
