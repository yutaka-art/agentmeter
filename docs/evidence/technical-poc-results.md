# Phase 03 Technical PoC v0.1.0 — 2026-11-25/26

目的：SDK接続、固定モデル、制限付きコード修正、Usage/コスト、独立評価、比較成立性。原本ZIPはreference/agentmeter-poc-v0.1.0.zip。元のREADME、package、core、CLI、fixture、tests含む。初版の自己テスト6/6はREADME/SELFTEST記録。SDK install/typecheckの初版作成環境ではDNS制約があったが、Owner Windowsで動作確認・typecheck成功。Windows Node 22.14.0（会話記録）。

実環境修正（会話復元、最終ファイルは未取得）：
```ts
const client = new CopilotClient({
  mode: command === 'models' || command === 'smoke' ? 'empty' : 'coding-agent',
  runtime: RuntimeConnection.forDefault({baseDirectory: process.env.COPILOT_HOME || join(homedir(), '.copilot')}),
  github: {useLoggedInUser: true}
});
```
必要なimport追加。Windows npm scriptの引数問題は `node --experimental-strip-types src/cli.ts ...` 直接実行。モデルvendorを `m.vendor` から取得、providerは別扱い。smokeはtoolなし設定へ修正。最終差分は取得できないため再構成コードを検証済みソースと呼ばない。

30モデル（auto含む、固定29、6 vendor）。比較候補 gpt-6.2-sol, claude-sonnet-5.5, claude-opus-5.5, gemini-4-carbon, mai-code-2。モデル一覧はその時点の契約での実測、普遍的な一覧ではない。明示effortなし、自然cache。

## Smoke（Windows）
| Model | duration ms | API ms | input | uncached/read/write | output | Nano AIU | usage/tool |
|---|---:|---:|---:|---|---:|---:|---|
| C | 2153 | 849 | 3898 | 4 / 1506 / 2388 | 12 | 624860000 | 1 / 0 |
| G | 2437 | 1114 | 3106 | 3 / 1271 / 1832 | 9 | 480310000 | 1 / 0 |

C=claude-sonnet-5.5、G=gpt-6.2-sol。両方PASSED。

## B01 coding（全10 PASSED）
原本fixtureはfilter後のslice/totalCount誤り、修正範囲src/tasks.mjsのみ。public2+acceptance10。ログ1で12/12 pass、変更範囲とモデル一致。原本評価はHost Node permission/TAP確認で、OS隔離や悪意ある出力偽装対策は未成立。

| Run | Model | agent ms | API ms | input | uncached | cache read | cache write | output | usage events | tool starts | Nano AIU |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| single | C | 8401 | 6811 | 101795 | 10 | 75735 | 26050 | 651 | 4 | 4 | 7922850000 |
| single | G | 12169 | 9810 | 73289 | 15 | 58172 | 15102 | 409 | 5 | 5 | 4769220000 |
| compare-1 | C | 9036 | 7466 | 101791 | 10 | 75732 | 26049 | 670 | 4 | 4 | 7941570000 |
| compare-1 | G | 12745 | 9670 | 73294 | 15 | 67643 | 5636 | 402 | 5 | 5 | 2490430000 |
| repeat-1 | C | 8747 | 7153 | 101799 | 10 | 75738 | 26051 | 664 | 4 | 4 | 7936130000 |
| repeat-2 | G | 13698 | 10561 | 73560 | 15 | 67841 | 5704 | 446 | 5 | 6 | 2553410000 |
| repeat-3 | C | 9416 | 7120 | 102078 | 10 | 93415 | 8653 | 769 | 4 | 4 | 3868400000 |
| repeat-4 | G | 11942 | 8663 | 58802 | 12 | 53212 | 5578 | 375 | 4 | 4 | 2304020000 |
| repeat-5 | C | 9779 | 7437 | 102086 | 10 | 93421 | 8655 | 792 | 4 | 4 | 3891960000 |
| repeat-6 | G | 11523 | 8501 | 58822 | 12 | 53227 | 5583 | 387 | 4 | 4 | 2317420000 |

証跡：single Gは `2026-11-26T00-27-02-032Z-bd595a91`、compare-1は `2026-11-26T00-45-00-797Z-41ab28ed`、repeatは `2026-11-26T00-51-30-204Z-8a8ab204`（UTC）。取得済み添付ログ1/2でsingle Gとcompare-1の主要指標確認。残りは会話要旨から復元、原始JSONは未取得。実際のrequest数は未確定（usage eventsと区別）。durationはsendAndWaitで全ライフサイクル時間ではない。

### 6反復試行の統計
| Model | n / pass | mean s | median s | sample SD s | total Nano AIU | mean Nano AIU |
|---|---|---:|---:|---:|---:|---:|
| C | 3 / 3 | 9.314 | 9.416 | 0.524 | 15696490000 | 5232163333.333 |
| G | 3 / 3 | 12.3877 | 11.942 | 1.154 | 7174850000 | 2391616666.667 |

合計22871340000。Cの平均時間がGより約24.8%短く、Gの平均費用がCより約54.3%低かった（この小規模実験のみ）。全10 coding合計45995410000、C31560910000/G14434500000。サンプル不足・cache自然変動につき総合ランキング不可。

### 料金・cache
標準 metadata両モデル uncached200/output1000/read10/write250（経験則の係数）。Claude 1h write400、normal threshold 200k、GPT threshold272k、long400/1500/20/500（過去観測、現行公式価格として扱わない）。context C 1m / G1.05m、output128k、effort low/medium/high/xhigh/max観測。実際のper-call価格区分は再検証要。

経験則 `(uncached*200 + read*10 + write*250 + output*1000)*1000` で表の10件を整数演算で再計算しすべて一致。C repeat1→repeat3（同モデル第1→第2）：uncached差0、read +176770000、write -4349500000、output +105000000、合計 -4067730000（-51.3%）、write token -66.8%、read share 74.4→91.5%、usage 4→4。G repeat2→repeat4：約-9.8%、usage5→4、tool6→4。観測差分で因果保証なし。Nano AIU≠通貨。

## 引き継ぎ上の注意
旧PoCのstatus/exit codes/aggregateは新設計と異なる（旧README参照）。旧集計はvalid trialのみ費用合計、新設計は全attempted。旧 `usageCalls` はevent数。raw resultを回収したらimported-pocで保存し、存在しない条件を追加しない。
