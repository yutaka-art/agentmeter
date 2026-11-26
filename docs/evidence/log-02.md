# Source log 02

元ファイル：貼り付けたテキスト（1）(2).txt。ローカルパス・認証情報パターン・メールアドレスの簡易マスキング済み。原文照合用の履歴であり公開用ではない。

````text
実行結果を共有します。

```
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> npm run typecheck

> agentmeter-poc@0.1.0 typecheck
> tsc --noEmit

PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> npm run models

> agentmeter-poc@0.1.0 models
> node --experimental-strip-types src/cli.ts models

(node:23360) ExperimentalWarning: Type Stripping is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
Results: <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc\results\2026-11-26T00-40-54-865Z-5dbedecd
┌─────────┬────────────────────────┬───────────────────────────────┬───────────────┬──────────────────┐
│ (index) │ id                     │ name                          │ vendor        │ provider         │
├─────────┼────────────────────────┼───────────────────────────────┼───────────────┼──────────────────┤
│ 0       │ 'auto'                 │ 'Auto'                        │ 'unknown'     │ 'GitHub Copilot' │
│ 1       │ 'claude-sonnet-5.5'    │ 'Claude Sonnet 5.5'           │ 'Anthropic'   │ 'GitHub Copilot' │
│ 2       │ 'claude-sonnet-5'      │ 'Claude Sonnet 5'             │ 'Anthropic'   │ 'GitHub Copilot' │
│ 3       │ 'claude-fable-5.2'     │ 'Claude Fable 5.2'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 4       │ 'claude-fable-5.1'     │ 'Claude Fable 5.1'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 5       │ 'claude-fable-5'       │ 'Claude Fable 5'              │ 'Anthropic'   │ 'GitHub Copilot' │
│ 6       │ 'claude-opus-5.5'      │ 'Claude Opus 5.5'             │ 'Anthropic'   │ 'GitHub Copilot' │
│ 7       │ 'claude-opus-4.8-fast' │ 'Claude Opus 4.8 (fast mode)' │ 'Anthropic'   │ 'GitHub Copilot' │
│ 8       │ 'claude-haiku-5.5'     │ 'Claude Haiku 5.5'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 9       │ 'claude-haiku-4.5'     │ 'Claude Haiku 4.5'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 10      │ 'gpt-6.2-sol'          │ 'GPT-6.2 Sol'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 11      │ 'gpt-6.2-astra'        │ 'GPT-6.2 Astra'               │ 'OpenAI'      │ 'GitHub Copilot' │
│ 12      │ 'gpt-6.1-sol'          │ 'GPT-6.1 Sol'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 13      │ 'gpt-6.1-terra'        │ 'GPT-6.1 Terra'               │ 'OpenAI'      │ 'GitHub Copilot' │
│ 14      │ 'gpt-6-sol'            │ 'GPT-6 Sol'                   │ 'OpenAI'      │ 'GitHub Copilot' │
│ 15      │ 'gpt-6-luna'           │ 'GPT-6 Luna'                  │ 'OpenAI'      │ 'GitHub Copilot' │
│ 16      │ 'gpt-6-astra'          │ 'GPT-6 Astra'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 17      │ 'gpt-5.6-sol'          │ 'GPT-5.6 Sol'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 18      │ 'gpt-5.6-luna'         │ 'GPT-5.6 Luna'                │ 'OpenAI'      │ 'GitHub Copilot' │
│ 19      │ 'gpt-5.3-codex'        │ 'GPT-5.3-Codex'               │ 'OpenAI'      │ 'GitHub Copilot' │
│ 20      │ 'mai-code-1.1-flash'   │ 'MAI-Code-1.1-Flash'          │ 'Microsoft'   │ 'GitHub Copilot' │
│ 21      │ 'gemini-4-carbon'      │ 'Gemini 4 Carbon'             │ 'Google'      │ 'GitHub Copilot' │
│ 22      │ 'gemini-4-argon'       │ 'Gemini 4 Argon'              │ 'Google'      │ 'GitHub Copilot' │
│ 23      │ 'grok-4.7'             │ 'Grok 4.7'                    │ 'xAI'         │ 'GitHub Copilot' │
│ 24      │ 'grok-4.6'             │ 'Grok 4.6'                    │ 'xAI'         │ 'GitHub Copilot' │
│ 25      │ 'kimi-k3'              │ 'Kimi K3'                     │ 'Moonshot AI' │ 'GitHub Copilot' │
│ 26      │ 'gemini-4-hydrogen'    │ 'Gemini 4 Hydrogen'           │ 'Google'      │ 'GitHub Copilot' │
│ 27      │ 'gemini-4-neon'        │ 'Gemini 4 Neon'               │ 'Google'      │ 'GitHub Copilot' │
│ 28      │ 'mai-code-2-flash'     │ 'MAI Code 2 Flash'            │ 'Microsoft'   │ 'GitHub Copilot' │
│ 29      │ 'mai-code-2'           │ 'MAI Code 2'                  │ 'Microsoft'   │ 'GitHub Copilot' │
└─────────┴────────────────────────┴───────────────────────────────┴───────────────┴──────────────────┘
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> $ModelA = "claude-sonnet-5.5"
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> $ModelB = "gpt-6.2-sol"
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> node --experimental-strip-types src/cli.ts compare --model $ModelA --model $ModelB --trials 1 --timeout 120 --accept-risk
(node:3656) ExperimentalWarning: Type Stripping is an experimental feature and might change at any time
(Use `node --trace-warnings ...` to show where the warning was created)
Results: <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc\results\2026-11-26T00-45-00-797Z-41ab28ed
┌─────────┬────────────────────────┬───────────────────────────────┬───────────────┬──────────────────┐
│ (index) │ id                     │ name                          │ vendor        │ provider         │
├─────────┼────────────────────────┼───────────────────────────────┼───────────────┼──────────────────┤
│ 0       │ 'auto'                 │ 'Auto'                        │ 'unknown'     │ 'GitHub Copilot' │
│ 1       │ 'claude-sonnet-5.5'    │ 'Claude Sonnet 5.5'           │ 'Anthropic'   │ 'GitHub Copilot' │
│ 2       │ 'claude-sonnet-5'      │ 'Claude Sonnet 5'             │ 'Anthropic'   │ 'GitHub Copilot' │
│ 3       │ 'claude-fable-5.2'     │ 'Claude Fable 5.2'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 4       │ 'claude-fable-5.1'     │ 'Claude Fable 5.1'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 5       │ 'claude-fable-5'       │ 'Claude Fable 5'              │ 'Anthropic'   │ 'GitHub Copilot' │
│ 6       │ 'claude-opus-5.5'      │ 'Claude Opus 5.5'             │ 'Anthropic'   │ 'GitHub Copilot' │
│ 7       │ 'claude-opus-4.8-fast' │ 'Claude Opus 4.8 (fast mode)' │ 'Anthropic'   │ 'GitHub Copilot' │
│ 8       │ 'claude-haiku-5.5'     │ 'Claude Haiku 5.5'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 9       │ 'claude-haiku-4.5'     │ 'Claude Haiku 4.5'            │ 'Anthropic'   │ 'GitHub Copilot' │
│ 10      │ 'gpt-6.2-sol'          │ 'GPT-6.2 Sol'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 11      │ 'gpt-6.2-astra'        │ 'GPT-6.2 Astra'               │ 'OpenAI'      │ 'GitHub Copilot' │
│ 12      │ 'gpt-6.1-sol'          │ 'GPT-6.1 Sol'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 13      │ 'gpt-6.1-terra'        │ 'GPT-6.1 Terra'               │ 'OpenAI'      │ 'GitHub Copilot' │
│ 14      │ 'gpt-6-sol'            │ 'GPT-6 Sol'                   │ 'OpenAI'      │ 'GitHub Copilot' │
│ 15      │ 'gpt-6-luna'           │ 'GPT-6 Luna'                  │ 'OpenAI'      │ 'GitHub Copilot' │
│ 16      │ 'gpt-6-astra'          │ 'GPT-6 Astra'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 17      │ 'gpt-5.6-sol'          │ 'GPT-5.6 Sol'                 │ 'OpenAI'      │ 'GitHub Copilot' │
│ 18      │ 'gpt-5.6-luna'         │ 'GPT-5.6 Luna'                │ 'OpenAI'      │ 'GitHub Copilot' │
│ 19      │ 'gpt-5.3-codex'        │ 'GPT-5.3-Codex'               │ 'OpenAI'      │ 'GitHub Copilot' │
│ 20      │ 'mai-code-1.1-flash'   │ 'MAI-Code-1.1-Flash'          │ 'Microsoft'   │ 'GitHub Copilot' │
│ 21      │ 'gemini-4-carbon'      │ 'Gemini 4 Carbon'             │ 'Google'      │ 'GitHub Copilot' │
│ 22      │ 'gemini-4-argon'       │ 'Gemini 4 Argon'              │ 'Google'      │ 'GitHub Copilot' │
│ 23      │ 'grok-4.7'             │ 'Grok 4.7'                    │ 'xAI'         │ 'GitHub Copilot' │
│ 24      │ 'grok-4.6'             │ 'Grok 4.6'                    │ 'xAI'         │ 'GitHub Copilot' │
│ 25      │ 'kimi-k3'              │ 'Kimi K3'                     │ 'Moonshot AI' │ 'GitHub Copilot' │
│ 26      │ 'gemini-4-hydrogen'    │ 'Gemini 4 Hydrogen'           │ 'Google'      │ 'GitHub Copilot' │
│ 27      │ 'gemini-4-neon'        │ 'Gemini 4 Neon'               │ 'Google'      │ 'GitHub Copilot' │
│ 28      │ 'mai-code-2-flash'     │ 'MAI Code 2 Flash'            │ 'Microsoft'   │ 'GitHub Copilot' │
│ 29      │ 'mai-code-2'           │ 'MAI Code 2'                  │ 'Microsoft'   │ 'GitHub Copilot' │
└─────────┴────────────────────────┴───────────────────────────────┴───────────────┴──────────────────┘
claude-sonnet-5.5 PASSED 9036 ms claude-sonnet-5.5
gpt-6.2-sol PASSED 12745 ms gpt-6.2-sol
┌─────────┬─────────────────────┬───────────┬───────┬────────┬──────────┬─────────────┬─────────────┬──────────────┬───────────────────┐
│ (index) │ model               │ attempted │ valid │ passed │ excluded │ successRate │ meanSeconds │ totalNanoAiu │ nanoAiuPerSuccess │
├─────────┼─────────────────────┼───────────┼───────┼────────┼──────────┼─────────────┼─────────────┼──────────────┼───────────────────┤
│ 0       │ 'claude-sonnet-5.5' │ 1         │ 1     │ 1      │ 0        │ 1           │ 9.036       │ 7941570000   │ 7941570000        │
│ 1       │ 'gpt-6.2-sol'       │ 1         │ 1     │ 1      │ 0        │ 1           │ 12.745      │ 2490430000   │ 2490430000        │
└─────────┴─────────────────────┴───────────┴───────┴────────┴──────────┴─────────────┴─────────────┴──────────────┴───────────────────┘
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> $Latest = Get-ChildItem .\results -Directory |
>>     Sort-Object LastWriteTime -Descending |
>>     Select-Object -First 1
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> Get-Content "$($Latest.FullName)\summary.json"
[
  {
    "model": "claude-sonnet-5.5",
    "attempted": 1,
    "valid": 1,
    "passed": 1,
    "excluded": 0,
    "successRate": 1,
    "meanSeconds": 9.036,
    "totalNanoAiu": 7941570000,
    "nanoAiuPerSuccess": 7941570000
  },
  {
    "model": "gpt-6.2-sol",
    "attempted": 1,
    "valid": 1,
    "passed": 1,
    "excluded": 0,
    "successRate": 1,
    "meanSeconds": 12.745,
    "totalNanoAiu": 2490430000,
    "nanoAiuPerSuccess": 2490430000
  }
]
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc> Get-Content "$($Latest.FullName)\runs.json"
[
  {
    "model": "claude-sonnet-5.5",
    "status": "PASSED",
    "durationMs": 9036,
    "creditsNano": 7941570000,
    "inputTokens": 101791,
    "outputTokens": 670,
    "observedModels": [
      "claude-sonnet-5.5"
    ],
    "usageCalls": 4,
    "toolCalls": 4,
    "resultDir": "<LOCAL_PROJECT_ROOT>\\agentmeter-poc-v0.1.0\\agentmeter-poc\\results\\2026-11-26T00-45-00-797Z-41ab28ed\\trial-1-1"
  },
  {
    "model": "gpt-6.2-sol",
    "status": "PASSED",
    "durationMs": 12745,
    "creditsNano": 2490430000,
    "inputTokens": 73294,
    "outputTokens": 402,
    "observedModels": [
      "gpt-6.2-sol"
    ],
    "usageCalls": 5,
    "toolCalls": 5,
    "resultDir": "<LOCAL_PROJECT_ROOT>\\agentmeter-poc-v0.1.0\\agentmeter-poc\\results\\2026-11-26T00-45-00-797Z-41ab28ed\\trial-1-2"
  }
]
PS <LOCAL_PROJECT_ROOT>\agentmeter-poc-v0.1.0\agentmeter-poc>
```
````
