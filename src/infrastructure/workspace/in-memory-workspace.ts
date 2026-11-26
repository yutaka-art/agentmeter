import type { StopResult } from '../../ports/agent-adapter/agent-adapter.js';
import type { WorkspaceFile, WorkspaceHandle, WorkspaceProvider } from '../../ports/workspace/workspace.js';

/**
 * Host-side workspace store. The authoritative workspace for a trial lives in host memory; an
 * agent container receives a copy over stdin and returns its export, which replaces the store
 * content only after the container has been stopped and removed.
 */
export class InMemoryWorkspaceProvider implements WorkspaceProvider {
  readonly #workspaces = new Map<string, Map<string, Uint8Array>>();
  #counter = 0;
  readonly #failDestroy: boolean;

  constructor(options: { failDestroy?: boolean } = {}) {
    this.#failDestroy = options.failDestroy ?? false;
  }

  create(fixture: readonly WorkspaceFile[]): Promise<WorkspaceHandle> {
    this.#counter += 1;
    const id = `ws-${String(this.#counter).padStart(4, '0')}`;
    this.#workspaces.set(id, new Map(fixture.map((f) => [f.path, new Uint8Array(f.content)])));
    return Promise.resolve({ id });
  }

  /** Writes one file (mock agents). */
  write(workspaceId: string, path: string, content: Uint8Array): void {
    this.#get(workspaceId).set(path, new Uint8Array(content));
  }

  /** Replaces the whole workspace with an agent export (real agents). */
  replace(workspaceId: string, files: readonly WorkspaceFile[]): void {
    const ws = this.#get(workspaceId);
    ws.clear();
    for (const f of files) ws.set(f.path, new Uint8Array(f.content));
  }

  read(workspaceId: string): WorkspaceFile[] {
    return [...this.#get(workspaceId).entries()].map(([path, content]) => ({ path, content: new Uint8Array(content) }));
  }

  export(handle: WorkspaceHandle): Promise<readonly WorkspaceFile[]> {
    try {
      return Promise.resolve(this.read(handle.id));
    } catch (error: unknown) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  }

  destroy(handle: WorkspaceHandle): Promise<StopResult> {
    if (this.#failDestroy) return Promise.resolve({ stopped: false, errors: ['workspace destroy failure'] });
    this.#workspaces.delete(handle.id);
    return Promise.resolve({ stopped: true, errors: [] });
  }

  get liveWorkspaces(): number {
    return this.#workspaces.size;
  }

  #get(id: string): Map<string, Uint8Array> {
    const ws = this.#workspaces.get(id);
    if (ws === undefined) throw new Error('unknown workspace');
    return ws;
  }
}
