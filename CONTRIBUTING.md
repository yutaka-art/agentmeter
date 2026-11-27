# Contributing / 貢献ガイド

AgentMeter is pre-release and maintained by its owner. Issues and small pull requests are welcome once the
project is public; larger changes should start with an issue.

## Ground rules
- Read [AGENTS.md](AGENTS.md) (working rules, security non-negotiables) and [SECURITY.md](SECURITY.md) first.
- Never commit tokens, PATs, organization names, business data or `agentmeter-results/`.
- Do not weaken isolation to make something work (network allowlist, container hardening, evaluator without
  network or secrets). Security changes need a design proposal and review.
- Normal CI never calls a live AI. Do not add tests that need a PAT.
- Keep `null` (not observed) distinct from `0`, and usage events distinct from model requests.

## Development
Requirements: Node.js 22 or 24, npm, Docker (for the opt-in container tests).

```sh
npm ci
npm run check          # typecheck, lint, unit tests, build
npm run check:pack     # package contents and install check
npm run build:agent-worker && npm run build:evaluator
npm run test:docker    # real-Docker isolation, evaluator and end-to-end tests
```

- TypeScript strict ESM, ESLint (type-checked rules), `node:test`. Tests first, smallest change, clear layer
  boundaries (domain / application / ports / infrastructure / cli are enforced by tests).
- Benchmarks live in `benchmarks/Bnn/`. A new benchmark needs calibration (a reference that passes and partial /
  spoofing candidates that fail) in `tests/docker-calibration.test.ts`.
- Pin exact dependency versions; avoid versions published less than two weeks ago. Copilot SDK updates need a
  separate review.
- Update `CHANGELOG.md` and, for design decisions, the matching file in `docs/development/`.

## Commit and pull requests
- One topic per pull request, with what changed, why, and how it was verified (commands and results).
- CI must pass on all platforms. Do not mark something verified that was not run.

---

## 日本語
- まず AGENTS.md と SECURITY.md を読んでください。秘密情報・業務データ・結果フォルダは commit しないでください。
- 隔離を弱める変更（通信許可の追加、コンテナ制限の緩和など）は、設計提案とレビューが必要です。
- 通常の CI では live AI を呼びません。PAT が必要なテストは追加しないでください。
- 開発手順は上のコマンドのとおりです。変更点は CHANGELOG.md に記録してください。
