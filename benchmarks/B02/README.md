# B02 — Feature: stable sorting in listTasks (DRAFT)

**Status: draft (scenarioVersion 0.1.0-draft).** Built while the Owner was away; the open points below need confirmation before B02 is used for comparisons.

| Path | Role | Visible to the agent |
|---|---|---|
| `fixture/` | TaskHub task service in TypeScript (filter + pagination, no sorting) | Yes |
| `fixture/tests/public.test.ts` | 4 public tests | Yes (read-only) |
| `evaluation/acceptance.test.ts` | 24 hidden tests | No |
| `calibration/` | reference (`reference.ts` + `reference-types.ts`) and a partial fix | No |

Pass condition (host judgment): all 28 expected tests pass exactly once, runner exit 0, only `src/task-service.ts` / `src/types.ts` changed.
Runs with Node.js type stripping (Node 22.18+ / 24): erasable TypeScript only.

## Open points (scenario-design.md marks them undecided)
- Default of `order` is set to `asc` in the prompt and tests (design: "sortBy/order 既定値は未確定").
- `order` without `sortBy` keeps the input order (test `order without sortBy keeps input order`).
- Default `limit` is 10 in this fixture (B01 used 2).
- Test count is 28 (design: "約28テストは暫定").
