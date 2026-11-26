# Evidence Index

| Evidence | 内容 | Provenance |
|---|---|---|
| [technical-poc-results.md](technical-poc-results.md) | PoC 12試行と費用、制約 | 取得ログ＋会話要旨の復元 |
| [isolation-spike-results.md](isolation-spike-results.md) | Spike全8実行項目、GO | 現スレッド直接ログ＋過去要旨 |
| [spike-reproduction.md](spike-reproduction.md) | 主な再現設定 | 履歴から抽出、今回再実行なし |
| [log-01.md](log-01.md) | single GPT run / usage / evaluation | 添付ログ（マスク済み） |
| [log-02.md](log-02.md) | typecheck/models/compare | 添付ログ（マスク済み） |
| [log-03.md](log-03.md) | SDK API探索 | 添付ログ（マスク済み） |
| [log-04.md](log-04.md) | SDK認証/ネットワーク型宣言 | 添付ログ（マスク済み） |
| [live-b01-2026-11-26.md](live-b01-2026-11-26.md) | live B01 の実行記録（Owner 実行） | Owner 共有の出力 |
| [live-check-2026-11-26.md](live-check-2026-11-26.md) | allowlist 下の実 PAT 認証・モデル一覧・smoke（Owner 実行） | Owner 共有の出力（PAT 非表示・非保存） |
| [original PoC ZIP](../../reference/agentmeter-poc-v0.1.0.zip) | 初版ソース | 取得できた元アーカイブのそのままコピー |

PoC ZIP SHA-256: `4d3dcb9b5183fed5b4d8f966d33bdf37531e6c46e4c625107d6801e97a57d657`。

未取得：Phase01〜04完全原文、ADR個別タイトル/採番、IMP001〜047個別原文、実環境の最終PoCソース/lockfile、全試行raw JSON、初期Spikeスクリプト原本、ダッシュボード原本。再回収後に対応する資料を更新する。未取得を「未実施」と混同しない。ログは簡易マスキングであり一般公開可能性を保証しない。

SDK docsの旧PoC参照URLは元ZIP READMEを参照。本資料は現時点でのSDK仕様の新規web調査ではなく、実測・型宣言と承認設計を引き継ぐための記録。
