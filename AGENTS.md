# AgentMeter — AI開発エージェント作業規約

## 役割と進め方
Ownerは仕様・設計・リリース承認とWindows実環境検証を担当。エージェントは設計の整理、実装、テスト、証跡・差分提示を担当する。ユーザーは一つずつ順番に進めることを希望している。
- PROJECT_STATUS.md、関連設計、実装計画を先に読む。既存repoと作業ツリーを確認する。未確認のファイルや接続を仮定しない。
- 一度に1 STEP。開始時に目的・変更範囲・合格条件を示す。検証結果を報告してOwnerの次STEP承認を待つ。簡潔に、日本語を基本とする。コード識別子は英語。
- 既存変更を消さない。秘密や業務データを探索しない。依存追加、ネットワーク使用、live AI、公開・push・publishは必要性と承認条件を確認。
- 実行したコマンド、テスト、結果、未実施項目を区別する。CI成功やテスト数を捏造しない。STATUSと関連ADR、バックログを更新する。
- 既存の承認済み設計を勝手に変更しない。資料の不一致・欠落は記録し、正式採番を発明しない。設計変更は提案→承認→ADR。

## セキュリティ非交渉条件
- 信頼されるHost control plane / Agent Worker / Evaluator Workerを分離。候補コードはHostで実行しない。Agent内でも生成コードを実行しない。
- Live codingはOS隔離、外部通信allowlist、認証隔離、成果物検証、独立評価、停止確認が成立するまでfail closed。`--accept-risk` は隔離の代替ではない。
- PAT・OAuth・組織情報をコード・ログ・結果・Docker build/args/env設定・Git履歴に保存しない。Host home/.copilot、Docker socket、業務フォルダをmountしない。SDK内部のプロセス環境への認証伝達は残存リスク。
- Node permission modelやSDK tool permissionだけをOS境界としない。Evaluatorはnetwork none、秘密なし。実行・評価・アーティファクト検証を分離し、stdoutのPASS文字列で合格させない。
- `--adapter mock` でも候補コードを実行するなら隔離が必要。通常CIはlive AIなし。禁止された通信や実行を回避するための設定緩和をしない。
- 実行後はコンテナ停止・削除を確認。停止確認不能なら後続試行を開始しない。危険なパス、symlink、junction、hardlink、特殊ファイル、過大データを拒否。

## 品質・開発
Node 22/24、TypeScript strict ESM、npm CLI、node:test、Ajv、ESLint、オフラインHTML。SDK 2.0.1固定（更新は別承認）。`npm ci`、typecheck、lint、test、buildを基礎とする。確定した依存はlockfile管理。テスト先行・最小変更・明確な境界。
`null` と0を区別。Usage event数とmodel request数を区別。固定モデル不一致・未観測は比較除外。報告費用と再計算を混同しない。公開前のゲートは docs/security/release-checklist.md。
