# Changelog

All notable changes are recorded here. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versions follow [Semantic Versioning](https://semver.org/). AgentMeter is pre-release and not published.

## [Unreleased] — 0.2.0

The npm package ships `dist`, `benchmarks`, `schemas`, `sandbox`, `templates`, README, LICENSE and
THIRD_PARTY_NOTICES (the design's pack allowlist); this changelog and SECURITY.md live in the repository.

### Added
- CLI: `doctor`, `models` (with `--pricing`), `benchmarks`, `smoke`, `run`, `compare`, `results`, `analyze`,
  `report` (HTML / JSON / CSV), documented exit codes, `--accept-risk` for every live run, hidden PAT prompt only.
- Benchmarks B01 bug fix, B02 feature, B03 refactoring (TypeScript AST checks), B04 unit tests (mutation scoring
  with a static test policy and behaviour-preserving rewrites), each calibrated on the real evaluator.
- Execution Guard: hardened containers (non-root, read-only, no capabilities, limits), deadline kill and verified
  removal with fail-closed halt; internal network with an allowlist CONNECT proxy for the agent.
- Independent evaluator in a container without network or credentials; host-side judgment over a nonce-protected
  result channel.
- Copilot adapter through the Agent Worker image (SDK 2.0.1 pinned) with credential transfer over stdin only.
- Immutable plans (balanced / round-robin / random / sequential), sequential engine with budget, cancellation and
  cleanup checks; atomic, validated result storage; PoC v0.1.0 import.
- Exact Nano AIU cost analysis: reported, recalculated (empirical rule) and estimated (catalog token prices)
  kept separate; statistics with coverage and cost per success over all attempted trials.
- Offline single-file HTML report: plain-language summary, glossary, Japanese / English, seven technical views,
  shareable mode, strict CSP.
- Multi-benchmark experiments (`--benchmark all` or a list) and combined reports over several experiments
  (`report --last N`), with a benchmark × model table in the summary.
- B05 / B06: the B01 task with repository custom instructions or a skill, to measure their effect
  (`compare --benchmark B01,B05,B06`).
- Model catalog prices (`models --pricing`) and an estimated cost from them, kept apart from reported cost.
- `npm run scan:secrets`, `npm run check:pack`, CI on Windows / Linux / macOS × Node 22 / 24 with a Linux
  real-Docker job, Dependabot with a 14-day cooldown.

### Security
- Live coding stays fail-closed unless isolation, allowlist, credential isolation, artifact validation,
  independent evaluation and stop verification are all in place.
- See [SECURITY.md](SECURITY.md) for boundaries and known residual risks.
