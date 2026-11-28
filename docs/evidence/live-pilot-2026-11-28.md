# Live pilot — 2026-11-28 (Owner run, CLI)

Owner ran the pilot from `docs/evaluation/live-measurement-plan.md` (stage 1) on Windows 11 / Docker Desktop with
the CLI (`node dist/cli/index.js`), commit `30896db` + image rebuild without package managers. The PAT was entered
by the Owner in the hidden prompt; the agent never saw it. First live runs through the CLI and first live runs of
non-OpenAI models, B02, B03 and B04.

## Model catalog (`models --adapter copilot --pricing`)
30 models (`auto` included, no prices for it). All 29 others report unit `ai_credits` per 1,000,000 tokens and no
multiplier. `gpt-6.2-sol`: input 200 / cache read 10 / cache write 250 / output 1000 — identical to the empirical
rule (1 AI credit = 10^9 Nano AIU). Some models report a cache-write price of 0.

## Smoke (tool-free, 1 call each)
| Model | Result | Reported cost (Nano AIU) |
|---|---|---|
| gpt-6.2-sol | authenticated, response matched, observed = requested, stopped | 767,350,000 (same as live check 2026-11-26) |
| claude-sonnet-5.5 | same | 594,360,000 |
| claude-haiku-5.5 | same | 30,446,000 |

## Coding trials (1 trial each, `--require-usage`)
| Experiment | Benchmark | Model | Result | Agent ms | Reported | Recalculated (empirical) | Estimated (catalog prices) |
|---|---|---|---|---|---|---|---|
| exp-20261128002215-b01-7f5520 | B01 | gpt-6.2-sol | PASSED 12/12 | 13,451 | 1,526,390,000 | matched | 1,526,390,000 |
| exp-20261128002250-b01-5d08e8 | B01 | claude-sonnet-5.5 | PASSED 12/12 | 11,766 | 2,493,390,000 | unsupported (model not validated) | 2,493,390,000 |
| exp-20261128002319-b01-12247d | B01 | claude-haiku-5.5 | PASSED 12/12 | 12,172 | 155,128,000 | unsupported | 155,128,000 |
| exp-20261128002347-b02-ad5576 | B02 | gpt-6.2-sol | PASSED 28/28 | 21,020 | 2,110,300,000 | matched | 2,110,300,000 |
| exp-20261128002426-b03-f3aa47 | B03 (1.0.0) | gpt-6.2-sol | FAILED 23/24 | 16,099 | 1,452,460,000 | matched | 1,452,460,000 |
| exp-20261128002510-b04-ca4904 | B04 | gpt-6.2-sol | PASSED (mutation) | 36,655 | 4,094,570,000 | matched | 4,094,570,000 |

All trials: execution completed, observed model = requested (matched), eligible, containers verified removed.
`npm run scan:secrets`: 142 files, 0 findings.

## Findings
1. **Estimated cost equals reported cost exactly in all 6 trials**, including both Claude models, for which the
   empirical rule is not validated. Per-call token counts × catalog prices reproduce the reported Nano AIU with no
   difference. (Data points, not proof of the official billing formula.)
2. **B03 1.0.0 had a benchmark defect.** The only difference between the live artifact and the reference was
   `filter: TaskFilter` without the `= {}` default; the hidden test "filterTasks empty filter returns all" called
   `filterTasks(tasks)` without a filter, which the prompt never required. Fixed in B03 1.1.0 (the test passes an
   explicit filter object); the live artifact is kept as calibration `required-filter.ts` and now passes 24/24.
   The 1.0.0 result stays as recorded and must not be compared with 1.1.0 results (different evaluator hash).
3. Claude models worked with the existing file-tool configuration (no tool-name problem as seen with early gpt runs).
