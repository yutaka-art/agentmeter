import type { StopResult } from '../../ports/agent-adapter/agent-adapter.js';
import type { WorkspaceFile, WorkspaceHandle, WorkspaceProvider } from '../../ports/workspace/workspace.js';

/** In-memory workspace provider for mock runs and tests. No filesystem access. */
export class MockWorkspaceProvider implements WorkspaceProvider {
  readonly #workspaces = new Map<string, Map<string, Uint8Array>>();
  #counter = 0;
  readonly failDestroy: boolean;

  constructor(options: { failDestroy?: boolean } = {}) {
    this.failDestroy = options.failDestroy ?? false;
  }

  create(fixture: readonly WorkspaceFile[]): Promise<WorkspaceHandle> {
    this.#counter += 1;
    const id = `mock-ws-${this.#counter}`;
    this.#workspaces.set(id, new Map(fixture.map((f) => [f.path, new Uint8Array(f.content)])));
    return Promise.resolve({ id });
  }

  /** Test / mock-adapter hook: writes a file as the agent would. */
  write(workspaceId: string, path: string, content: Uint8Array): void {
    const ws = this.#workspaces.get(workspaceId);
    if (ws === undefined) throw new Error('unknown workspace');
    ws.set(path, content);
  }

  export(handle: WorkspaceHandle): Promise<readonly WorkspaceFile[]> {
    const ws = this.#workspaces.get(handle.id);
    if (ws === undefined) return Promise.reject(new Error('unknown workspace'));
    return Promise.resolve([...ws.entries()].map(([path, content]) => ({ path, content: new Uint8Array(content) })));
  }

  destroy(handle: WorkspaceHandle): Promise<StopResult> {
    if (this.failDestroy) return Promise.resolve({ stopped: false, errors: ['mock workspace destroy failure'] });
    this.#workspaces.delete(handle.id);
    return Promise.resolve({ stopped: true, errors: [] });
  }

  get liveWorkspaces(): number {
    return this.#workspaces.size;
  }
}
