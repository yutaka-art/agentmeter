import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { REPO_ROOT } from './support/paths.js';

interface CodingModule {
  selectFileTools(builtin: readonly string[], options?: { skills?: boolean }): string[];
}

describe('agent worker tool selection', () => {
  it('offers the skill tool only when the scenario enables skills (B06)', async () => {
    const coding = (await import(pathToFileURL(resolve(REPO_ROOT, 'sandbox', 'agent-worker', 'coding.mjs')).href)) as CodingModule;
    const builtin = ['bash', 'view', 'glob', 'grep', 'edit', 'skill', 'web_fetch', 'task'];
    const off = coding.selectFileTools(builtin);
    const on = coding.selectFileTools(builtin, { skills: true });
    assert.equal(off.includes('builtin:skill'), false);
    assert.equal(on.includes('builtin:skill'), true);
    for (const tools of [off, on]) {
      for (const banned of ['builtin:bash', 'builtin:web_fetch', 'builtin:task']) assert.equal(tools.includes(banned), false, banned);
    }
    assert.equal(coding.selectFileTools(['view', 'edit'], { skills: true }).includes('builtin:skill'), false, 'not offered when the runtime has no skill tool');
  });
});
