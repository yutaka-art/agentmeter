# 未取得原文の照合計画

現状でもSTEP05-02開始可能。以下は完全な記録を残すための回収対象。原文を取得できたら、差分をOwnerに提示して更新。特に実装の安全条件が矛盾する場合は厳格な条件を維持し、明示承認を求める。

| 回収対象 | 使い道 |
|---|---|
| Phase01〜04の会話原文 / 承認回答 | requirements/ADR詳細の照合 |
| ADR001〜120の個別一覧 | 正式ID・タイトル・決定理由・代替案・status |
| IMP001〜047 | backlogの正式IDと完了/未完状態 |
| Windows PoC最終source + package-lock | SDK initialization/vendor/metrics差分確認 |
| 12 trialのmanifest/usage/result/evaluation | import fixture、10件cost再照合、smoke provenance |
| Spike全probe/Dockerfile | 正確な再現手順、SDK runtime mode確認 |
| 旧HTML dashboard | 表示差分、Usage eventの誤ラベル修正 |

回収時は秘密・業務データ・実アカウント名・raw responseなどを必要最小限にする。ユーザーのローカルディレクトリを無断探索しない。一般公開資料と内部引き継ぎ資料を分離。
