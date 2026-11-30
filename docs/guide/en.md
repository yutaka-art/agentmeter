# AgentMeter user guide (English)

AgentMeter is a local CLI that gives several GitHub Copilot models **the same task under the same conditions**
and puts their success rate, usage (cost) and time side by side. Pass / fail is decided by hidden tests in an
isolated evaluator container, never by the AI itself. It does not produce an overall ranking.

> Unofficial tool, not affiliated with GitHub or Microsoft. Public preview (v0.2.0).

## 1. Setup
| Requirement | Check |
|---|---|
| Node.js 22 or 24 | `node --version` |
| Docker (Docker Desktop on Windows / macOS) | `docker version` |
| A Copilot-enabled account and a fine-grained PAT with **Copilot Requests: Read** only | [PAT handling](../security/pat-guide.md) (Japanese) |

```sh
npm ci
npm run build
npm run build:agent-worker   # container that runs Copilot (SDK 2.0.1)
npm run build:evaluator      # grading container (no network)
node dist/cli/index.js doctor --adapter mock
```
When every `doctor` check is ok you are ready. Below, `agentmeter` means `node dist/cli/index.js`.

Installing from npm instead of cloning (the package ships the container sources under `sandbox/`):
```sh
npm install -g @yutaka-art/agentmeter
cd "$(npm root -g)/@yutaka-art/agentmeter"
docker build --pull=false -t agentmeter-agent-worker:0.2.0-dev sandbox/agent-worker
docker build --pull=false -t agentmeter-evaluator:0.2.0-dev sandbox/evaluator-image
agentmeter doctor --adapter mock
```

## 2. Try it without inference
```sh
agentmeter benchmarks
agentmeter compare --benchmark B01 --model mock-model-a --model mock-model-b --adapter mock
agentmeter report --latest --report-format html    # open the printed file in a browser
agentmeter compare --benchmark all --model mock-model-a --model mock-model-b --adapter mock --trials 1   # all benchmarks at once
agentmeter report --last 2                         # combine the two latest experiments into one report
```
The mock adapter does no inference and changes no files, so trials are FAILED and the report shows a
"sample data" banner.

## 3. Compare real models
```sh
agentmeter models --adapter copilot --pricing
agentmeter run --benchmark B01 --model <model-id> --adapter copilot --accept-risk --require-usage
agentmeter compare --benchmark B01 --model <A> --model <B> --trials 3 --adapter copilot --accept-risk --require-usage --budget nano_aiu:60000000000
```
- The PAT is requested in a hidden prompt for every command; arguments, environment and config files are refused.
- `--accept-risk` (required every time) acknowledges that the run consumes Copilot usage and lets an AI write code.
- `--budget` stops before the next trial once the limit is reached; Ctrl+C stops before the next trial and keeps
  the results so far.

## 4. Benchmarks
| ID | Kind | Task | Pass condition |
|---|---|---|---|
| B01 | Bug fix | Fix filtering combined with pagination | all 12 hidden tests pass, no change outside the allowed file |
| B02 | Feature | Add stable sorting to a TypeScript listing | all 28 tests pass |
| B03 | Refactoring | Consolidate duplicated filtering into one function | all 24 behaviour and AST-structure tests pass |
| B04 | Unit tests | Write tests for a correct implementation | tests pass on the original and catch ≥ 80 % of 10 hidden faulty versions, including all 4 critical ones |

## 5. Reading results
- The report's first view ("Summary") shows per model the **success rate (m of n)**, **cost per success** and
  **median working time**; see the "Glossary" view for terms.
- Three kinds of cost are kept apart: **reported** (usage GitHub Copilot reported, used for cost per success and
  budgets), **recalculated** (validated empirical rule, for reconciliation) and **estimated** (from the model
  catalog prices captured at run time, reference only). Nothing is converted to money.
- Share `report --shareable` output only, after running `npm run scan:secrets`.

## 6. Exit codes
0 success · 1 benchmark failure / timeout / forbidden change · 2 invalid configuration · 3 Docker, auth,
isolation or storage problem · 4 model mismatch / unverified / required usage missing · 5 budget stop · 130 Ctrl+C.

## 7. Safety in short
- AI-generated code never runs on your machine; it runs in containers that are removed and verified absent.
  If removal cannot be verified, later trials do not start.
- The Copilot container can reach only GitHub / Copilot API hosts on port 443; the grading container has no
  network and no secrets. Details: [SECURITY.md](../../SECURITY.md).
