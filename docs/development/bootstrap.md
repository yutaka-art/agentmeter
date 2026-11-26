# STEP 05-02 — Project Bootstrap / v0.2.0

Owner GO済み。次に実施する唯一のSTEP。ここで製品の全機能を実装しない。

## 作業手順案
1. 実際の作業環境・repo・Node/npm/git確認。旧PoCと別にし、既存変更を保護。private初期化方針。npm名が未確認ならprivate flagを維持。
2. `package.json` (name候補 agentmeter、version 0.2.0、type module、bin dist/cli/index.js、Node22/24対象)、strict TS/tsc、ESLint、node:test、lockfile、gitignoreを整備。具体的な依存バージョンは現行互換性確認後固定。
3. 承認済みdirectory layout、最小CLI help/version、domain/application/ports/infrastructureの境界。未実装commandは明示的に非対応・非ゼロ終了、成功を装わない。
4. README(日英方針)、MIT予定ライセンス（権利者確認）、docsとAGENTS、STATUS、設計/ADR復元資料を配置。原本と新規案を区別。
5. オフラインunit test、typecheck、lint、build、CLI help/versionの動作確認。依存インストールには許可されたネットワークのみ使用。必要なら初回npm installでlock生成→npm ci再現。

## 合格条件（作業案、開始時に確認）
- [ ] node 22環境でinstall/typecheck/lint/test/build成功（Node24/他OS未検証は別記）。
- [ ] compiled CLIのhelp/version、unknown commandの終了コードを確認。
- [ ] domainがSDK/FS/Dockerに依存しない構造をテストまたはreview。
- [ ] secrets/PoC results/参考ZIPはnpm配布・Git公開対象外。PAT不要、live AIなし。
- [ ] 変更一覧、実行コマンド、実測、残課題、Windows再現手順を報告。

未実装領域：実SDK adapter、schemas、guard、live benchmark、dashboard、公開。次はOwner承認後05-03。Repo作成・push・publish・外部アカウントへのアクセスは別承認。Work/Codexのアクセス権を推測しない。
