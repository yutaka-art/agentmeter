# STEP 05-11 HTML report — 実装上の判断（提案、正式ADR採番なし）

dashboard-design.md（ADR 090〜099 の範囲）に基づく。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| H-1 | 1 ファイルの HTML（`reports/report.html`）。CSS とスクリプトは `templates/dashboard/{styles.css, app.js}` から埋め込み、外部 CDN・フォント・画像・通信なし | single-file offline | 提案 |
| H-2 | CSP（meta）：`default-src 'none'`、スクリプトは埋め込み本文の sha256 のみ許可、`connect-src / img-src / font-src / form-action / base-uri 'none'`、スタイルは inline のみ。`frame-ancestors` は meta では効かないため指定しない | 「CSP で network 禁止」 | 提案 |
| H-3 | データは `<script type="application/json">` に `<` `>` `&` U+2028 / U+2029 をエスケープして埋め込み、描画は textContent / createElement のみ（HTML を解釈する API を使わない） | XSS 対策（AT 15） | 提案 |
| H-4 | 7 画面：Overview、Benchmark Comparison、Cost Analysis、Cache Analysis、Agent Profiler、Model Catalog、Trial Details。テーマ切替、キーボード操作（ボタン）、色に依存しない表示（数値・文字を併記） | 設計の画面一覧 | 提案 |
| H-5 | view model は canonical + analysis（cost / summary）からのみ作成。ブラウザで料金を再計算しない | 「ブラウザで料金再計算しない」 | 提案 |
| H-6 | key findings は決定論的な定型文（試行数、構成ごとの passed / eligible、費用 coverage、再計算の一致数、注意書き）。順位付け・因果の断定・LLM による解釈なし | 設計どおり | 提案 |
| H-7 | `--shareable`：環境情報、理由文（raw error 相当）、session / correlation id、event payload を含めない。プロンプト・ソース・diff・ローカルパスは通常モードでも含めない | allowlist 方式 | 提案 |
| H-8 | `--open` は明示指定時のみ既定アプリで開く（shell を使わず引数で渡す）。自動起動はしない | 「browser 自動起動なし」 | 提案 |
| H-9 | P1 の waterfall / simulation / timeline / 複数実験比較 / 画像出力、P2 の Pareto / advisor は未実装 | 範囲外 | 提案 |

実測：unit 216件（pass 215 / skip 1）、実 Docker 36件 pass。Chromium（Playwright）で mock 実験のレポートを表示し、スクリプトが CSP 下で動作し 7 画面が描画されることを確認（コンソールエラーは meta の frame-ancestors 警告のみ → 削除済み）。

## 2026-11-27 一般向けの「まとめ」画面（Owner 指示：レポートが理解しにくい）
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| H-10 | 最初の画面を「まとめ / Summary」にする。何を測ったか（課題・回数・同条件・独立判定）を 1 段落で説明し、モデルごとに成功率（n 回中 m 回）、成功 1 回あたりのコスト、消費量合計、作業時間の中央値をカードで表示 | 開発者以外（登壇の聴衆、導入担当）が最初の画面だけで要点をつかめるようにする | Owner指示（2026-11-27） |
| H-11 | 「ひとことで言うと」は指標ごとの事実（最も高い成功率、最も低い成功あたりコスト、最も短い中央値時間）だけを Host で決定的に算出。同値は全員を列挙、比較不能なら出さない。総合順位は付けず、試行 5 回未満では偶然の可能性を明記 | product-vision の非目標「総合ランキング」を維持 | Owner指示 |
| H-12 | コストは Nano AIU を AIU（10^9 で割る単位換算のみ、BigInt で厳密）で表示。0.01 AIU 以上は小数 2 桁（四捨五入）、未満は厳密値。金額・プレミアムリクエストには換算しない | 単位換算は推定ではない。cost-analyzer の「根拠なし換算しない」を維持 | Owner指示 |
| H-13 | 日本語 / English 切替（既定は日本語）、用語集（試行、成功率、対象外、未確認、AIU、成功あたりコスト、作業時間、キャッシュ、mock）。既存 7 画面は「詳細（技術者向け）」として残す | 登壇とチーム共有の両方に使う | Owner指示 |
| H-14 | origin が live 以外（mock / imported-poc）のときは「試験用データ」バナーを必ず表示 | 偽データを実測と誤認させない | Owner指示 |

確認：Chromium で日本語・英語のまとめ画面と用語集を表示し、コンソールエラー 0。小さい値でもグラフが潰れないよう、棒グラフの縮尺を最大値基準に修正。

## 2026-11-28 課題 × モデルの表と複数実験のまとめレポート（P1 の前倒し、Owner 指示「残りを継続」）
| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| H-15 | 「まとめ」に課題 × モデルの表（合格 n/m、作業時間の中央値、使ったクレジット）を追加。複数課題の実験と、まとめレポートで表示 | 登壇の結果スライドと本番計測（課題ごとに compare）を 1 枚で見せる | 提案 |
| H-16 | `report --last N` / `--experiment A --experiment B …` で複数実験を 1 つの HTML にまとめる。件数・費用は厳密に合算、中央値は全試行から再計算、詳細画面の ID は e1: / e2: で区別。出力は最新の実験の `reports/combined-report.html`（HTML のみ） | 横断比較（requirements の P1）。既存の実験データは変更しない | 提案 |
| H-17 | まとめたときにモデルごとの課題・回数がそろわない場合は、モデル別の合計・グラフ・「ひとことで言うと」を出さず、課題ごとの表で比べるよう表示 | 解いた課題が違うモデルの合計を比べると誤解を招く | 提案 |
