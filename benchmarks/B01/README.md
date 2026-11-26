# B01 — Bug Fix: listTasks filtering with pagination

Reconstructed from the AgentMeter PoC v0.1.0 fixture (reference ZIP) for the STEP 05-06 engine.

| Path | Role | Visible to the agent |
|---|---|---|
| `fixture/` | Starting workspace (TaskHub mini fixture, JS) | Yes |
| `fixture/tests/public.test.mjs` | 2 public tests (also re-run by the evaluator from this trusted copy) | Yes (read-only) |
| `evaluation/acceptance.test.mjs` | 10 hidden acceptance tests | No |
| `calibration/` | Reference fix and a partial fix used only for calibration | No |
| `prompt.md` | Task prompt | Yes |
| `scenario.json` | Allowed / readable paths, expected test names (12), timeouts, policy | Host only |

Pass condition (host judgment): all 12 expected tests reported exactly once and passed, runner exit 0, and no change outside `src/tasks.mjs`.
Differences from the PoC: tests run in the isolated evaluator harness (fd 3 result channel, nonce) instead of TAP summary parsing; the acceptance test import path is `../src/tasks.mjs` because tests live under `evaluation/`.
