# B05 — B01 with custom instructions

Same task, fixture, prompt, hidden tests and pass condition as [B01](../B01/README.md), plus a repository
custom-instructions file (`fixture/.github/copilot-instructions.md`) that the Copilot runtime loads for the session
(`instructions.skipCustomInstructions: false`). Everything else (tools, permissions, isolation) is unchanged.

Use it with B01 in one experiment to see what custom instructions change:
`agentmeter compare --benchmark B01,B05 --model <A> --model <B> --trials 1 …`
The instructions describe the project's conventions (order of filtering, counting and paging). They are
project knowledge a team would write down, so they are expected to help; the point is to measure how much
(success, time, tokens and cost).
