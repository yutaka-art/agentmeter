# Project Context

AgentMeterはGitHub Copilotの複数モデルを同一条件で実測し、コード品質・時間・トークン・キャッシュ・利用コスト・エージェント挙動を比較するOSS。特定モデルの宣伝・総合ランキングではなく、測定条件と観測事実を透明化する。

- 名称 AgentMeter（承認済み。npm名/商標/Repo名の利用可否は未確認）。非公式OSS、MIT予定。
- 発表目標：2026-12-18 GitHub Year End Jam（別件の12/15 Copilot Metrics Viewer登壇とは別）。
- Phase 01〜02：4カテゴリ、固定モデル、公平な条件、独立評価、CLI+HTML、将来Adapter拡張を承認。個別STEP原文は未取得。
- Phase 03：v0.1.0 Technical PoC、Windows実環境でモデル一覧、smoke 2回、coding 10回成功。PoCはOS隔離未実装であり本体の安全性の証明には使わない。
- Phase 04：11 STEP承認済み。モジュラーモノリス、Adapter、Engine、シナリオ、Data、Cost、CLI、Dashboard、Security、実装計画。ADR候補120件。
- Phase 05：Isolation Spikeの8実行項目成功、09最終GOをOwner承認。次は05-02。一般公開はNO-GOのまま。

実装場所候補：Windows `C:\Project\GitHub\_Original\agentmeter`。旧PoCは `agentmeter-poc-v0.1.0` 以下。Work/Codexがその場所へ実際にアクセスできるかは確認が必要。ZIP交換を継続してもよいがrepoをSingle Source of Truthにする。実装先の既存ファイルを上書きしない。
