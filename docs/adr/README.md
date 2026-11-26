# ADR Index — 復元版

Phase 04承認済みのADR候補001〜120。**個別の正式タイトルと番号対応は取得できていない。** 下記の範囲と決定内容は会話の承認要旨に基づく。各番号のADRを捏造しない。本ファイルは索引であり120本の原文ではない。原文回収時に個別ファイルへ分離し、status/source/dateを照合する。

| 範囲 | STEP | Decision group | 詳細 |
|---|---|---|---|
| 001–012 | 04-01 | local modular monolith, CLI, adapter, file storage, offline HTML, isolated exec, no telemetry, best-effort budget | [System](../architecture/system-design.md) |
| 013–024 | 04-02 | TS/Node/ESM, tsc, parseArgs, Ajv, SDK pin, node:test, Docker, CI, repo layout | [System](../architecture/system-design.md) |
| 025–035 | 04-03 | Adapter/session contracts, caps, events, usage, model verification, mock | [Adapter](../architecture/agent-adapter.md) |
| 036–047 | 04-04 | immutable plan, sequential/balanced, timing, statuses, stop, retry, stats | [Engine](../architecture/benchmark-engine.md) |
| 048–057 | 04-05 | 4 scenarios, TaskHub, mutation testing, fixture/eval integrity | [Scenarios](../benchmarks/scenario-design.md) |
| 058–067 | 04-06 | canonical schema, null, origin, persistence, versioning, cross-ref | [Data](../architecture/data-model.md) |
| 068–078 | 04-07 | native units, exact cost, empirical rule, reconcile, coverage | [Cost](../architecture/cost-analyzer.md) |
| 079–089 | 04-08 | CLI command/config/consent/exit/plan/budget | [CLI](../architecture/cli-reference.md) |
| 090–099 | 04-09 | seven views, offline, shareable, deterministic findings | [Dashboard](../architecture/dashboard-design.md) |
| 100–112 | 04-10 | threat model, credentials/egress, isolation, independent eval, QA/CI/release | [Security](../security/threat-model.md) |
| 113–120 | 04-11 | 12 Epic, 17 STEP, release milestones, fallback | [Plan](../development/implementation-plan.md) |

計120件（連続範囲）。番号対応が不明な決定を追加採番しない。
