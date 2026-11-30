# Security policy / セキュリティポリシー

AgentMeter runs an AI coding agent and executes the code it produces. Security is a release blocker,
not a feature. The design is documented in [docs/security/isolation-policy.md](docs/security/isolation-policy.md)
and the threat model in [docs/security/threat-model.md](docs/security/threat-model.md).

## Supported versions
AgentMeter is pre-release (0.x). Only the latest commit on `main` receives fixes.

## Reporting a vulnerability
- Do **not** open a public issue for a vulnerability.
- Use GitHub's private vulnerability reporting for this repository ("Security" → "Report a vulnerability").
- Include the AgentMeter version (`agentmeter --version`), OS, Docker version, and minimal steps to reproduce.
- **Never include a real token, PAT, organization name or business data** in a report. Revoke any token that
  may have been exposed before reporting.

We aim to acknowledge reports within 7 days. There is no bug bounty.

## Security boundaries (summary)
| Boundary | Guarantee | How it is checked |
|---|---|---|
| Host | Never runs candidate (AI-generated) code | Architecture tests; all candidate code runs in containers |
| Agent Worker | Non-root, read-only root, no capabilities, resource limits, only an internal network with an allowlist proxy (GitHub / Copilot API hosts, port 443, SNI checked) | Real-Docker tests `docker-egress`, `docker-integration`, `docker-coding-worker` |
| Evaluator | No network, no credentials, verdict decided on the host from a nonce-protected channel; stdout "PASS" strings are ignored | `docker-evaluator`, `docker-calibration` |
| Credentials | PAT read from a hidden prompt only, passed to the worker over stdin, never in arguments, env, images, logs or results | `docker-agent-worker`, `npm run scan:secrets` |
| Cleanup | Every container is killed, removed and verified absent; if that cannot be verified, the run halts (fail closed) | `execution-guard`, `docker-e2e` |

Known residual risks (accepted by the Owner for the public preview on 2026-11-30, see [docs/development/release-readiness.md](docs/development/release-readiness.md)):
the PAT is visible in the environment of SDK child processes inside the worker container while it runs;
traffic to allowlisted hosts cannot be inspected (TLS); test-runner tampering inside the same process is mitigated,
not eliminated, for B01–B03.

## For users
- Create a fine-grained PAT with **Copilot Requests: Read only** and a short expiry; revoke it after measuring
  ([docs/security/pat-guide.md](docs/security/pat-guide.md)).
- Run `npm run scan:secrets` before sharing results, and share `report --shareable` output only.
- Do not point AgentMeter at business repositories; it runs only the bundled benchmark fixtures.

---

## 日本語
- 脆弱性は公開 issue に書かず、GitHub の非公開の脆弱性報告（Security → Report a vulnerability）で連絡してください。
- 報告には本物のトークン・PAT・組織名・業務データを含めないでください。漏れた可能性のあるトークンは先に失効してください。
- 7 日以内の受領連絡を目標とします（報奨金制度はありません）。
- 安全境界の詳細は上の表と docs/security/ 配下を参照してください。
