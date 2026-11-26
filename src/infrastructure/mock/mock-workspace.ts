import { InMemoryWorkspaceProvider } from '../workspace/in-memory-workspace.js';

/** In-memory workspace provider for mock runs and tests. No filesystem access. */
export class MockWorkspaceProvider extends InMemoryWorkspaceProvider {}
