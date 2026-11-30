# STEP 05-17 公開ゲートの棚卸し（2026-11-27）

docs/security/release-checklist.md の各項目について、現状と残作業をまとめる。**公開（npm publish、public repo、live coding 機能の公開）は未承認**。本書は判断材料であり、承認を意味しない。

凡例：✅ 満たす / 🟡 一部 / ❌ 未着手・未達

| # | ゲート項目 | 状態 | 現状（根拠） | 残作業 | 担当 |
|---|---|---|---|---|---|
| 1 | 全 P0 要件・安全テスト完了、重大/高リスクの未解決なし | 🟡 | P0 は 2026-11-28 にモデル価格の snapshot（`models --pricing`）と推定コストを追加して実装完了（unit 243、実 Docker 59、CI 全 job 成功）。既知の残存リスク：SDK 子プロセス環境の PAT（実行中のみ）、ECH 時の SNI 検査、allowlist 内ホストへの送出、B01〜B03 の同一プロセス内 runner 改変、ベースイメージの OS 脆弱性（#6） | 残存リスクを「受容 / 対策」に Owner が分類する | Owner |
| 2 | OS 隔離・allowlist と迂回防止・認証漏洩・停止・transfer・評価偽装対策を実測 | ✅ | Windows + Docker Desktop で実測済み（docker-egress、docker-evaluator、docker-e2e ほか）。live check / live B01 で通信先 2 ホストのみ・残存 0 | 2026-11-27 CI（GitHub ubuntu-latest）で実 Docker 59/59 を確認済み | — |
| 3 | 対応 OS ごとの実測と未対応の扱い明記 | 🟡 | Windows 11 / Node 24：全テスト。Linux / Node 22：unit のみ（オフラインコンテナ）。macOS：未実測 | CI で Win/Linux/macOS × Node 22/24 の unit・pack・install を確認済み（2026-11-27）。実 Docker は Windows（Docker Desktop）と Linux。macOS の実 Docker は未実測。対応 OS 宣言は Owner 判断 | Owner 判断 |
| 4 | B01〜B04 の校正・評価 | ✅ | 4 課題とも実評価コンテナで校正済み。live パイロット（2026-11-28、CLI 経由）で B01 を 3 モデル（gpt / Claude Sonnet / Claude Haiku）、B02〜B04 を gpt-6.2-sol で実行し、B03 の仕様外テストを発見・修正（1.1.0）。推定コストは全試行で報告値と一致（docs/evidence/live-pilot-2026-11-28.md） | 2026-11-30 本番計測で 4 課題 × 3 モデル × 3 回を実施（docs/evidence/main-measurement-2026-11-30.md） | 完了 |
| 5 | PoC 10 coding 試行の cost reconciliation 一致・原始データ照合 | 🟡 | log-01（集計値）と live 5 試行の per-call で費用式が一致。PoC の原始データは一部未取得（STATUS「Provenance」） | 原始データが揃わない場合は「照合済み範囲」を明記して公開判断 | Owner |
| 6 | CI / test / build、npm pack / install / CLI 動作、dependency / container / SBOM scan | 🟡 | CI 全 8 job 成功（Win/Linux/macOS × Node 22/24、Linux 実 Docker、供給網 job）。`check:pack`（内容 allowlist + インストール + CLI）OK。npm 依存の脆弱性 0。SBOM（npm パッケージと 2 イメージ、CycloneDX）を CI の成果物として生成。Trivy のイメージ検査（HIGH/CRITICAL）：固定した node 22 ベースイメージ（Debian 12）由来が 39 件（大半は修正版なし、zlib の CRITICAL 1 件は will_not_fix）、ベースイメージ同梱の npm 由来が 10 件。AgentMeter と SDK の依存は 0 件 | 2026-11-28：更新候補を実測比較（node 22 bookworm-slim の最新 = 現在の digest 39 件、trixie-slim 51〜52 件）。更新しても減らないため digest は据え置き。代わりに両イメージから npm / npx / yarn / corepack を削除（実行時に不要、ベース外の指摘の大半）。残りは Debian 12 の修正版待ち。検査を「失敗扱い」にする基準は公開判断時に決定 | Owner 判断（基準） |
| 7 | npm 名 / 商標 / ライセンス、依存の配布可否、README / SECURITY / CONTRIBUTING / CODE_OF_CONDUCT / SUPPORT / CHANGELOG / third-party notices | 🟡 | 文書類はすべて作成済み（2026-11-28、利用ガイド日英を含む）。THIRD_PARTY_NOTICES は lockfile から生成し CI で最新性を検査。依存はすべて MIT / BSD-3-Clause。npm 名 `agentmeter` は第三者が使用中のため、公開名を `@yutaka-art/agentmeter` に決定（Owner 2026-11-28、コマンド名は `agentmeter` のまま） | 公開名の決定（例：scoped `@yutaka-art/agentmeter`）、README に商標・非提携の表記を追加済み（2026-11-28、法的確認ではない）、SDK を含むイメージを配布する場合の再配布条件の確認（現状は利用者がローカルで build） | Owner 判断 |
| 8 | npm 公開権限、OIDC trusted publishing / staged publishing、検証済み tarball・承認 ref のみ | 🟡 | 2026-11-28：手動・承認制のリリースワークフローを準備（既定 dry run、OIDC provenance、`private: true` の間は publish 不可）。公開名 `@yutaka-art/agentmeter` | npmjs.com での trusted publishing 設定、`npm-publish` environment の承認者設定（公開 GO 後） | Owner |
| 9 | shareable report から秘密 / パス / 原文の除外、通信なし、XSS / CSV 検証 | ✅ | report テスト（CSP、埋め込み JSON、shareable の allowlist）、CSV 数式無害化、秘密スキャン 0 件 | 実測データのレポートでも `scan:secrets` を確認（pat-guide.md） | Owner 実行時 |
| 10 | Owner による明示的な公開 GO | ❌ | 未承認 | — | Owner |

## 12/18 登壇との関係
- 登壇は公開ゲートと切り離せる。product-vision の方針どおり「ローカルでのデモと実測結果の紹介」なら、項目 8・10 は不要。
- 登壇で「OSS として公開済み」と言う場合は、項目 1〜10 をすべて満たす必要がある（現実的には 12/18 までに 2・3・6・7 の完了が必要で、push / repo 作成の承認が前提）。

## 推奨（提案）
1. 12/18 は**非公開のままローカルデモ + 実測結果**で登壇する（公開は登壇後に判断）。
2. 登壇前にやる価値があるもの：private repo への push と CI 実走（項目 2・3・6 が進み、「全 OS で自動テストしている」と言える）、項目 7 の文書類の起案。
3. 登壇後：公開範囲（npm か GitHub のみか）を決めてから項目 7・8 を仕上げ、Owner GO。

## 公開判断（2026-11-30、Owner）
Owner が「今すぐ公開して OK」と明示（公開 GO、項目 10）。あわせて次を承認した。

| 項目 | 決定 |
|---|---|
| 1 残存リスク | 上表の既知の残存リスク（SDK 子プロセス環境の PAT、ECH 時の SNI 検査、allowlist 内ホストへの送出、B01〜B03 の同一プロセス内 runner 改変、ベースイメージの OS 脆弱性）を public preview として**受容**。SECURITY.md に明記 |
| 3 対応 OS | Windows（Docker Desktop）と Linux を実測済みとして案内。macOS は unit・pack・install のみ CI 確認、実 Docker は未実測と明記 |
| 5 PoC 原始データ | 照合済み範囲（log-01 の集計値と live per-call）のみを根拠とし、未取得分は STATUS の Provenance に記載のまま |
| 6 スキャン基準 | CI でイメージの HIGH / CRITICAL のうち**修正版があるもの**を失敗扱い（`--ignore-unfixed --exit-code 1`）。修正版のないものは報告のみ。`npm audit --omit=dev --audit-level=high` も失敗扱いに変更 |
| 7 公開名 | `@yutaka-art/agentmeter`（コマンド名 `agentmeter`） |
| 8 npm 公開 | `private` を外し、`publishConfig`（public、provenance）と `repository` を追加。初回は npm に該当パッケージが存在しないため、trusted publishing の設定前に Owner が自分の npm アカウントで手動公開するか、npmjs.com で trusted publisher を先に登録する。`npm-publish` environment の承認者は Owner |

実施（2026-11-30）：
- Git 履歴（origin の全ブランチ）を秘密情報の形式で検査：検出はテスト用のダミー値のみ。作者メールはすべて noreply。
- GitHub リポジトリを public 化。secret scanning、push protection、非公開の脆弱性報告を有効化。
- 新しいスキャン基準で CI が 6 件（HIGH、Debian 12 の PAM・zstd・zlib、修正版あり）を検出したため、両イメージの Dockerfile でこれらのパッケージだけを更新（ベースイメージの digest は据え置き）。12/18 用の本番計測（同日）は更新前のローカルイメージで実行しており、変更は OS ライブラリのみで計測対象のコードには影響しない。
- 2026-11-30：Owner が自分の npm アカウント（2 段階認証あり）で `@yutaka-art/agentmeter@0.2.0` を手動公開（`--provenance=false`、初回のため）。公開物の shasum `3d2daf9d…` はローカルで検証した tarball と一致し、新しいフォルダへのインストールと `--version` / `benchmarks` の動作を確認。次回以降は trusted publishing（release.yml、`npm-publish` environment）で provenance 付きで公開する。
