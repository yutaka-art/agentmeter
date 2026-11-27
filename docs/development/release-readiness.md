# STEP 05-17 公開ゲートの棚卸し（2026-11-27）

docs/security/release-checklist.md の各項目について、現状と残作業をまとめる。**公開（npm publish、public repo、live coding 機能の公開）は未承認**。本書は判断材料であり、承認を意味しない。

凡例：✅ 満たす / 🟡 一部 / ❌ 未着手・未達

| # | ゲート項目 | 状態 | 現状（根拠） | 残作業 | 担当 |
|---|---|---|---|---|---|
| 1 | 全 P0 要件・安全テスト完了、重大/高リスクの未解決なし | 🟡 | P0 コマンド・4 課題・安全テスト 22 項目は実装・自動テスト済み（unit 237、実 Docker 59、security-acceptance-matrix.md）。既知の残存リスク：SDK 子プロセス環境の PAT（実行中のみ）、ECH 時の SNI 検査、allowlist 内ホストへの送出、B01〜B03 の同一プロセス内 runner 改変 | 残存リスクを「受容 / 対策」に Owner が分類する | Owner |
| 2 | OS 隔離・allowlist と迂回防止・認証漏洩・停止・transfer・評価偽装対策を実測 | ✅ | Windows + Docker Desktop で実測済み（docker-egress、docker-evaluator、docker-e2e ほか）。live check / live B01 で通信先 2 ホストのみ・残存 0 | 2026-11-27 CI（GitHub ubuntu-latest）で実 Docker 59/59 を確認済み | — |
| 3 | 対応 OS ごとの実測と未対応の扱い明記 | 🟡 | Windows 11 / Node 24：全テスト。Linux / Node 22：unit のみ（オフラインコンテナ）。macOS：未実測 | CI で Win/Linux/macOS × Node 22/24 の unit・pack・install を確認済み（2026-11-27）。実 Docker は Windows（Docker Desktop）と Linux。macOS の実 Docker は未実測。対応 OS 宣言は Owner 判断 | Owner 判断 |
| 4 | B01〜B04 の校正・評価 | 🟡 | 4 課題とも実評価コンテナで校正済み（正解 PASS、部分解・偽装 FAIL）。live は B01・1 モデルのみ | 12/3〜12/5 の実測（live-measurement-plan.md）で B02〜B04 の live 動作を確認 | Owner 実行 |
| 5 | PoC 10 coding 試行の cost reconciliation 一致・原始データ照合 | 🟡 | log-01（集計値）と live 5 試行の per-call で費用式が一致。PoC の原始データは一部未取得（STATUS「Provenance」） | 原始データが揃わない場合は「照合済み範囲」を明記して公開判断 | Owner |
| 6 | CI / test / build、npm pack / install / CLI 動作、dependency / container / SBOM scan | 🟡 | ローカルで check・`check:pack`（内容 allowlist + インストール + CLI 実行）OK。`npm audit --omit=dev` 0 件。CI ワークフローは作成済み・未実走 | CI は 2026-11-27 に全 job 成功。残りは container scan と SBOM 生成の導入（追加 Actions の SHA 固定） | エージェント |
| 7 | npm 名 / 商標 / ライセンス、依存の配布可否、README / SECURITY / CONTRIBUTING / CODE_OF_CONDUCT / SUPPORT / CHANGELOG / third-party notices | 🟡 | LICENSE（MIT, yutaka-art）、README（日英、2026-11-27 更新）あり。依存は ajv / ajv-formats（MIT）。Copilot SDK は Agent Worker イメージ内のみで npm パッケージには含まない | npm 名 `agentmeter` の空き確認（ネットワーク）、"Copilot" を含む表現の商標上の扱い確認、SECURITY / CONTRIBUTING / CODE_OF_CONDUCT / SUPPORT / CHANGELOG / THIRD_PARTY_NOTICES の作成、SDK の再配布条件の確認（イメージ配布する場合） | エージェント起案 + Owner 確認 |
| 8 | npm 公開権限、OIDC trusted publishing / staged publishing、検証済み tarball・承認 ref のみ | ❌ | 未着手（package は `private: true`） | 公開を決めた後に設計。publish は分離 job・承認 ref のみ | 公開 GO 後 |
| 9 | shareable report から秘密 / パス / 原文の除外、通信なし、XSS / CSV 検証 | ✅ | report テスト（CSP、埋め込み JSON、shareable の allowlist）、CSV 数式無害化、秘密スキャン 0 件 | 実測データのレポートでも `scan:secrets` を確認（pat-guide.md） | Owner 実行時 |
| 10 | Owner による明示的な公開 GO | ❌ | 未承認 | — | Owner |

## 12/18 登壇との関係
- 登壇は公開ゲートと切り離せる。product-vision の方針どおり「ローカルでのデモと実測結果の紹介」なら、項目 8・10 は不要。
- 登壇で「OSS として公開済み」と言う場合は、項目 1〜10 をすべて満たす必要がある（現実的には 12/18 までに 2・3・6・7 の完了が必要で、push / repo 作成の承認が前提）。

## 推奨（提案）
1. 12/18 は**非公開のままローカルデモ + 実測結果**で登壇する（公開は登壇後に判断）。
2. 登壇前にやる価値があるもの：private repo への push と CI 実走（項目 2・3・6 が進み、「全 OS で自動テストしている」と言える）、項目 7 の文書類の起案。
3. 登壇後：公開範囲（npm か GitHub のみか）を決めてから項目 7・8 を仕上げ、Owner GO。
