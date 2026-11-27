# B04 — Unit Test: write tests for listTasks

The agent writes unit tests for the (correct) B01 reference `listTasks`. The tests are judged by
mutation testing in the evaluator container, never on the host.

| Path | Role | Visible to the agent |
|---|---|---|
| `fixture/` | Correct `src/tasks.mjs`, README and a stub `tests/tasks.test.mjs` (no tests) | Yes |
| `evaluation/mutants/M01–M10.mjs` | 10 curated faulty variants of `src/tasks.mjs` | No |
| `evaluation/equivalents/E01–E02.mjs` | 2 behaviour-preserving rewrites of `src/tasks.mjs` | No |
| `calibration/` | strong, weak, fs-spoof, source-pinning, never-finishing and skipped suites | No |
| `scenario.json` | `allowedPaths` = the test file only; `mutation` block (target, mutants, threshold, per-run timeout) | Host only |

| Mutant | Fault | Critical |
|---|---|---|
| M01 | status filter ignored | yes |
| M02 | priority filter ignored | yes |
| M03 | totalCount counts unfiltered input | yes |
| M04 | pagination applied before filtering | yes |
| M05 | page treated as zero-based | no |
| M06 | page holds limit + 1 items | no |
| M07 | combined filters use OR | no |
| M08 | page 0 accepted | no |
| M09 | input elements modified | no |
| M10 | out-of-range page returns the first page | no |

## Evaluation (protocol `agentmeter.evaluator-mutation/1`)
1. Static policy on the candidate tests (TypeScript parser from the evaluator image): imports only
   `node:test`, `node:assert`, `node:assert/strict` and `../src/tasks.mjs`; no dynamic import,
   `require`, `process`, `globalThis`, `eval`, `Function`, `import.meta`, computed property access or
   source introspection (`toString`, `constructor`, `prototype` …). A violation fails the trial.
2. Baseline on the trusted original (from the scenario, not from the candidate workspace): at least
   one test, all passed, none skipped, exit 0.
3. Each equivalent rewrite: same result as the baseline. This rejects suites that pin the source
   text (for example `String(listTasks)`) instead of behaviour.
4. Each mutant in a fresh test process with a 10 s per-run timeout. Mutants are sent by position,
   without ids. A mutant is killed only when the run finished, reported at least one failed test and
   exited non-zero; timeouts and malformed output never count as kills.
5. Host judgment: kill rate ≥ 0.8 and all critical mutants (M01–M04) killed. Verdict counts are
   passed = killed, failed = survived, total = 10.

A failing baseline or a rejected equivalent stops the run early. The scenario loader checks that
`evaluationTimeoutSeconds` covers every run at its full per-run timeout plus 30 s.

Calibration (real evaluator image, `tests/docker-calibration.test.ts`): stub FAIL (baseline), strong
10/10 PASS, weak FAIL, `node:fs` spoof FAIL (static policy), source pinning FAIL (equivalent
rejected), never-finishing FAIL (per-run timeout), skipped test FAIL (baseline).

Known limits: the mutants live in this repository, so a public benchmark can leak into training
data (scenario-design.md). Spoofed runner output cannot help a suite pass: killing a mutant still
requires observing a behavioural difference that the original and both equivalents do not show.
