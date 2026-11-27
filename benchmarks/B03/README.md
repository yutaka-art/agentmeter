# B03 — Refactoring: consolidate duplicated task filtering

| Path | Role | Visible to the agent |
|---|---|---|
| `fixture/` | TaskHub service where `listTasks` and `countTasks` duplicate the filter predicate | Yes |
| `fixture/tests/public.test.ts` | 2 public regression tests | Yes (read-only) |
| `evaluation/regression.test.ts` | 18 hidden behaviour tests (list, count, and `filterTasks` called dynamically) | No |
| `evaluation/structure.test.mjs` | 4 hidden structural tests on the TypeScript AST | No |
| `calibration/` | reference, partial (count still duplicated) and behaviour-changing refactors | No |

Pass condition (host judgment): all 24 expected tests pass exactly once, runner exit 0, only `src/task-service.ts` changed.
The structural tests load the TypeScript compiler from the evaluator image (`npm run build:evaluator`), never from the candidate.
