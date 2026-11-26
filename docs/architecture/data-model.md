# Data Model — STEP 04-06 / ADR 058〜067

L1 sanitized source → canonical → analysis → presentation。JSON Schema 2020-12、Ajv strict、additionalProperties:false、意味上のcross-reference検証。schemaVersionをデータ種別ごとに保持。未対応版は拒否、migration P1。

Manifest: experiment ID, environment, version, origin, settings, status/time。Plan: 不変config、scenario/model snapshot参照、試行予定、strategy/seed。Model: vendor/provider、source、capability、effort、price metadata。Scenario: fixture/prompt/eval/policy hash、Git version。Trial: execution/evaluation/eligibility、reason、requested/observed、timing、usage、artifact refs。

欠損値はnullと理由 unsupported / not_collected / collection_error。usage completenessとcost completeness別。model/agent/providerの重複視点は加算しない。inputIncludesCache/outputIncludesReasoningはtrue/false/unknown。model request countとusage event count別。origin live / mock / imported-pocを明示。旧PoCにない条件・時刻・指標を発明しない。

```text
agentmeter-results/<experiment-id>/
  manifest.json  plan.json  progress.json
  snapshots/models.json  snapshots/scenarios.json
  trials/trial-001/
    result.json  usage.json  evaluation.json
    events.jsonl  permissions.jsonl  artifacts/
  analysis/cost-analysis.json  summary.json  runs.json
  reports/report.html  summary.csv
```

plan/snapshot/final trialは不変、progress/manifest statusは更新可、analysis/report再生成可。原子的書き込み、安全相対path、参照検証。機密をsanitization前に永続化しない。集計：planned/attempted/eligible/passed/failed/excluded/notStarted、rates/coverageを別表示。
