# Dashboard — STEP 04-09 / ADR 090〜099

Single-file offline HTML、vanilla JS/SVG、外部CDN/APIなし。1 experiment。filter/sort/theme、keyboard、responsive、色だけに依存しない。`agentmeter report --latest [--shareable] [--open]`。canonical/analysisからview modelを生成し、ブラウザで料金再計算しない。

| View | 主な表示 |
|---|---|
| Overview | experiment条件、coverage、試行状態、key findings |
| Benchmark Comparison | 成功/失敗/除外、時間、分布、費用 |
| Cost Analysis | reported/recalculated/estimated、rule、reconciliation、driver |
| Cache Analysis | cache read/write/uncached、ratioと欠損 |
| Agent Profiler | request count vs usage event count、tool/permission、timing |
| Model Catalog | vendor/provider、capability、effort、価格snapshot |
| Trial Details | 個別状態、観測モデル、sanitized evidence |

key findingsは決定論的・慎重な説明、LLMによる解釈なし。順位付けなし。origin live/mock/imported-poc、partial/missing/coverage明示。旧画面でusage eventをModel Callsと誤ラベルした点を修正。denied permissionはviolationではない。

shareableはallowlist方式でlocal path、prompt/source/diff/raw error、識別子除外。安全JSONエスケープ（`<`等）、textContent、CSPでnetwork禁止、CSV formula injection防止。P0は数値driver、P1 waterfall/sim/timeline/cross-experiment/image export、P2 Pareto/advisor。
