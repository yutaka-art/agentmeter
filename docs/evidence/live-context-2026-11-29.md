# Live: custom instructions and skills (B05 / B06) — 2026-11-29 (Owner run, CLI)

Models gpt-6.2-sol and claude-haiku-5.5, one trial per benchmark and model, `--require-usage`. All trials passed,
observed model = requested, containers verified removed. One trial each: differences may be chance.

## Run 1 — exp-20261129044509-multi-fd7355 (B01 / B05 / B06, commit 5303028)
| Benchmark | Model | First-call input | Total input | Output | Credits (AIU) | Agent s | Tools |
|---|---|---|---|---|---|---|---|
| B01 | gpt-6.2-sol | 4,128 | 17,827 | 221 | 1.0368 | 12.7 | view, view, apply_patch, view |
| B05 | gpt-6.2-sol | 4,258 | 18,379 | 233 | 1.5838 | 13.5 | view, view, apply_patch, view |
| B06 | gpt-6.2-sol | 4,125 | 17,815 | 224 | 1.0390 | 12.8 | view, view, apply_patch, view |
| B01 | claude-haiku-5.5 | 6,459 | 27,936 | 771 | 0.1533 | 12.8 | view, view, view, edit |
| B05 | claude-haiku-5.5 | 6,658 | 28,613 | 771 | 0.1191 | 12.3 | view, view, view, edit |
| B06 | claude-haiku-5.5 | 6,460 | 27,998 | 811 | 0.1184 | 13.2 | glob, view, view, edit |

- B05: first-call input +130 / +199 tokens → the custom instructions were loaded.
- B05 cost: gpt +53 %, haiku −22 % with almost the same total tokens; the difference is the cache split
  (gpt: cache write 4,853 vs 2,647; haiku: cache read 24,098 vs 20,381).
- B06: first-call input −3 / +1 → the skill was **not** loaded. Cause: the built-in `skill` tool was filtered out with
  the other non-file tools. Fixed in commit 5517a11 (E-36).

## Run 2 — exp-20261129045015-multi-2269b1 (B01 / B06 after the fix)
| Benchmark | Model | First-call input | Total input | Output | Credits (AIU) | Agent s | Tools |
|---|---|---|---|---|---|---|---|
| B01 | gpt-6.2-sol | 4,125 | 22,154 | 272 | 1.1480 | 14.6 | view ×3, apply_patch, view |
| B06 | gpt-6.2-sol | 4,384 | 28,836 | 264 | 1.8071 | 16.1 | **skill**, view ×3, apply_patch, view |
| B01 | claude-haiku-5.5 | 6,463 | 28,079 | 830 | 0.1199 | 13.1 | glob, view, view, edit |
| B06 | claude-haiku-5.5 | 6,905 | 30,859 | 932 | 0.1752 | 13.3 | glob, view ×3, edit |

- B06: first-call input +259 / +442 → the skill catalog is offered; gpt-6.2-sol invoked the `skill` tool, haiku did not.
- B06 cost: gpt +57 %, haiku +46 % against B01 in the same run. Pass/fail unchanged on this easy task.
- B01 varied between runs (gpt 1.04 → 1.15 AIU, 4 → 5 calls): run-to-run variance is real; use ≥ 3 trials for claims.

## Runs 3–4 and aggregate (2026-11-29 12:29 / 2026-11-30 00:16, commit after 5517a11)
Experiments exp-20261129122914-multi-63aed5 and exp-20261130001614-multi-3d1e74 (B01 / B05 / B06, same two models),
all trials passed. Aggregate over the valid runs (B01: 4 runs, B05: runs 1, 3, 4, B06: runs 2, 3, 4):

| Model | Benchmark | Passed | Median agent s | Mean credits (min–max) | Mean first-call input | `skill` used |
|---|---|---|---|---|---|---|
| gpt-6.2-sol | B01 | 4/4 | 14.1 | 1.207 (1.037–1.528) | 4,127 | – |
| gpt-6.2-sol | B05 | 3/3 | 13.6 | 1.420 (1.098–1.584) | 4,260 | – |
| gpt-6.2-sol | B06 | 3/3 | 15.1 | 1.756 (1.714–1.807) | 4,383 | 3/3 |
| claude-haiku-5.5 | B01 | 4/4 | 13.1 | 0.128 (0.119–0.153) | 6,459 | – |
| claude-haiku-5.5 | B05 | 3/3 | 12.3 | 0.115 (0.111–0.119) | 6,660 | – |
| claude-haiku-5.5 | B06 | 3/3 | 13.1 | 0.167 (0.163–0.175) | 6,904 | 0/3 |

Reading: on this easy task neither custom instructions nor the skill changed pass/fail or time much; the skill raised
cost for both models (gpt +45 %, haiku +30 %); custom instructions lowered haiku's cost (−10 %) and moved gpt's within a
wide range (+18 % on average). gpt-6.2-sol invoked the skill every time, claude-haiku-5.5 never did.
