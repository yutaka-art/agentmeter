# CLI Reference — STEP 04-08 / ADR 079〜089

| Command | 例・条件 |
|---|---|
| doctor | SDK/auth/runtime/isolation/evaluator診断。discoveryはDockerなしでも可、コード実行はfail closed |
| models | `--vendor Anthropic --model ID --pricing --format json` |
| benchmarks | `--id B04 --category bug-fix` |
| smoke | `--model ID --accept-risk`、toolなし |
| run | `--benchmark B01 --model ID --trials 1 --accept-risk` |
| compare | `--benchmark B01 --model A --model B --trials 3 --accept-risk`、既定3/config |
| results | `--limit 10` |
| analyze | `--latest` または `--experiment ID` |
| report | `--latest --report-format html --shareable --open`（json/csvも） |
| init | P1 |

共通：`--adapter copilot|mock`, `--config`, `--results-dir ./agentmeter-results`, `--format text|json`, `--verbose`, `--quiet`, `--no-color`, help/version。`--timeout 120`, `--evaluation-timeout 60`, balanced strategy + seed、natural cache、`--budget nano_aiu:20000000000`, `--plan-only`, `--require-usage`。最大20試行、逐次、duplicate/unknown model拒否、auto/fusion不可。effort条件を揃える。

live時 `--accept-risk` をその都度CLIで必須（config禁止）。plan-onlyは推論なし、discovery/auth可、保存plan replayはP1。live再検証/再plan。予算はbest effort、追跡不完全/閾値到達で新trial停止。results/analyze/reportはofflineでSDK不要、latestは有効manifest（incomplete含む）。browser自動起動なし。JSON stdout単一document、progress stderr。

| Exit | 意味 |
|---|---|
| 0 | success |
| 1 | benchmark fail/timeout/policy |
| 2 | invalid configuration |
| 3 | infra/auth/isolation/storage |
| 4 | mismatch/unverified/required usage missing |
| 5 | budget stop |
| 130 | Ctrl+C |

設定優先順位 CLI > config > defaults、scenario制約は上書き不可。credentials/consentはconfigに保存しない。実装の詳細flag名で未照合のものはOwner確認。PoC v0.1.0のexit/limit/集計とは異なるため混同しない。
