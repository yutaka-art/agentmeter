# Requirements — Phase 01〜04 統合復元

P0は初期公開の必須、P1は拡張、P2は将来。原文の個別IDは未照合。以下は確認できた設計内容を要件化したもので、新たな正式採番ではない。

| 領域 | P0 | P1/P2 |
|---|---|---|
| CLI | doctor, models, benchmarks, smoke, run, compare, results, analyze, report | init、再開/replay等 |
| モデル | 明示ID、vendor/provider/agent分離、価格/能力snapshot、観測照合 | 他Adapter、alias解決は別設計 |
| シナリオ | B01〜04外部定義、保護hash、固定条件、独立評価 | シナリオ追加 |
| Engine | 不変plan、逐次、seed/strategy、停止、失敗/欠損管理 | resume |
| Usage | token/cache/reasoning/time/event/model情報、欠損理由 | 詳細プロファイル拡張 |
| Cost | Nano AIU整数文字列、reported/recalculated/estimated、coverage | 仮説シミュレーション、long context、Pareto |
| Results | バージョン付きJSON Schema、原子的保存、安全相対path、PoC import | schema migration |
| Report | 7画面、offline、shareable、明示coverage/警告 | 比較横断・画像出力等 |
| Security | OS隔離、allowlist、最小権限、秘密なしEvaluator、fail closed、実行停止 | 強化継続 |
| Quality | mock/contract/unit/integration/security、CI、配布検証 | 対応プラットフォーム拡張 |

受入は各設計ファイルに従う。時間・費用の平均を成功試行だけで有利に見せない。失敗・除外も開示。欠損や料金の不明点を明確にする。実装機能、計画、PoC実測を混同しない。
