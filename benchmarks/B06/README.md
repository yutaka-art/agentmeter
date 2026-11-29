# B06 — B01 with a skill

Same task, fixture, prompt, hidden tests and pass condition as [B01](../B01/README.md), plus one skill
(`fixture/.github/skills/list-pagination-review/SKILL.md`) loaded from the workspace
(`skills: { enabled: true, directories: ['.github/skills'], includedBuiltinSkills: [] }`). Custom instructions
stay off. Everything else (tools, permissions, isolation) is unchanged; shell stays disabled, so a skill
cannot run scripts.

Compare with B01 (and B05) in one experiment: `agentmeter compare --benchmark B01,B05,B06 …`
