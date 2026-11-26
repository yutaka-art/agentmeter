# Source log 04

元ファイル：貼り付けたテキスト（1）(4).txt。ローカルパス・認証情報パターン・メールアドレスの簡易マスキング済み。原文照合用の履歴であり公開用ではない。

````text
実行結果を共有します
```
PS <LOCAL_PROJECT_ROOT>> $Probe = @'
>> import { readdirSync, readFileSync } from 'node:fs';
>> import { join } from 'node:path';
>>
>> const root = '/opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist';
>>
>> const targets = [
>>   'ClientGitHubOptions',
>>   'NetworkConfig',
>>   'GetAuthStatusResponse'
>> ];
>>
>> function scan(dir) {
>>   for (const entry of readdirSync(dir, { withFileTypes: true })) {
>>     const path = join(dir, entry.name);
>>
>>     if (entry.isDirectory()) {
>>       scan(path);
>>       continue;
>>     }
>>
>>     if (!/\.d\.(ts|mts|cts)$/.test(entry.name)) continue;
>>
>>     const lines = readFileSync(path, 'utf8').split('\n');
>>
>>     for (const target of targets) {
>>       const pattern = new RegExp(
>>         '\\b(interface|type|class)\\s+' + target + '\\b'
>>       );
>>
>>       for (let i = 0; i < lines.length; i++) {
>>         if (!pattern.test(lines[i])) continue;
>>
>>         console.log('\n=== ' + target + ' ===');
>>         console.log(path + ':' + (i + 1));
>>
>>         console.log(
>>           lines.slice(
>>             Math.max(0, i - 5),
>>             i + 75
>>           ).join('\n')
>>         );
>>       }
>>     }
>>   }
>> }
>>
>> scan(root);
>> '@
PS <LOCAL_PROJECT_ROOT>>
PS <LOCAL_PROJECT_ROOT>> $Probe | docker run --rm -i `
>>   --pull never `
>>   --network none `
>>   --read-only `
>>   --user 1000:1000 `
>>   --cap-drop ALL `
>>   --security-opt no-new-privileges=true `
>>   agentmeter-sdk-spike:0.1.0 `
>>   node --input-type=module -

=== ClientGitHubOptions ===
/opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:2974
     * ```
     */
    onGetTraceContext?: TraceContextProvider;
}
/** Owned-runtime GitHub authentication and first-party telemetry forwarding; not per-session identity. */
export interface ClientGitHubOptions {
    /**
     * GitHub token to use for authentication.
     * When provided, the token is passed to the runtime via environment variable.
     * This takes priority over other authentication methods.
     */
    token?: string;
    /**
     * Whether to use the logged-in user for authentication.
     * When true, the runtime will attempt to use stored OAuth tokens or gh CLI auth.
     * When false, only explicit tokens such as github.token are used; environment variable
     * tokens (COPILOT_GITHUB_TOKEN, GH_TOKEN, GITHUB_TOKEN) are ignored.
     * @default true (but defaults to false when github.token is provided)
     */
    useLoggedInUser?: boolean;
    /**
     * Experimental. Receives GitHub telemetry events the runtime forwards to
     * this connection. When set, the client opts each session it creates or
     * resumes into telemetry forwarding and dispatches each
     * `gitHubTelemetry.event` notification to this connection-global handler;
     * each {@link GitHubTelemetryNotification} carries its originating
     * `sessionId`.
     *
     * @experimental
     */
    onTelemetry?: (notification: GitHubTelemetryNotification) => void | Promise<void>;
}
/** Host overrides for model discovery and model-request transport. */
export interface ClientModelOptions {
    /**
     * Custom handler for listing available models.
     * When provided, client.listModels() calls this handler instead of
     * querying the runtime. Useful in BYOK mode to return models
     * available from your custom provider.
     */
    onListModels?: () => Promise<Model[]> | Model[];
    /**
     * Custom handler for outbound model-layer requests (experimental).
     *
     * When provided, the client registers as the runtime's request handler
     * on connection: every outbound model-layer request the runtime would
     * otherwise have issued itself — plain HTTP, streaming SSE, and
     * WebSocket — is dispatched back to the handler over JSON-RPC. The
     * handler returns the response verbatim, exactly as if the runtime had
     * issued the request itself.
     *
     * Subclass {@link CopilotRequestHandler} and override the hooks you need;
     * an instance that overrides nothing is a transparent pass-through.
     *
     * v1 notes:
     * - HTTP (buffered and streaming SSE) and WebSocket transports are all
     *   intercepted. The handler receives a `transport` discriminator on the
     *   {@link CopilotRequestContext} for both.
     * - The handler is set process-globally on the runtime; the same
     *   handler is invoked for every session created on this client.
     *
     * @experimental
     */
    requestHandler?: CopilotRequestHandler;
}
/** Settings for runtimes owned by this client. Attached TCP connections use the existing server's configuration. */
export interface OwnedRuntimeOptions {
    /**
     * Base directory for Copilot data (session state, config, etc.).
     * Sets the COPILOT_HOME environment variable on the spawned runtime.
     * In-process hosts also keep their runtime cache in this directory's `cache` subdirectory.
     * When not set, the runtime defaults to ~/.copilot.
     * Unavailable when attaching to an existing runtime via {@link RuntimeConnection.forTcp}.
     */
    readonly baseDirectory?: string;
    /**
     * Server-wide idle timeout for sessions in seconds.
     * Sessions without activity for this duration are automatically cleaned up.
     * Set to 0 or omit to disable (sessions live indefinitely).
     * Unavailable when attaching to an existing runtime via {@link RuntimeConnection.forTcp}.

=== NetworkConfig ===
/opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:340
 * Each callback receives a `signal` that aborts when the runtime stops waiting: it cancels the
 * request (for example when its wait times out) or the connection closes. The SDK then stops
 * awaiting the callback and ignores any later result.
 * @experimental
 */
export interface NetworkConfig {
    /**
     * `connection` (the default) serves only requests made for sessions this client creates or resumes;
     * `runtime` also serves the runtime's shared background traffic. Only one connection at a time can
     * hold `runtime` scope, so startup fails if another client holds it. The registration ends when the
     * connection closes.
     */
    scope?: NetworkScope;
    /**
     * Returns the proxies for `request.url` as a PAC-style list such as
     * `PROXY proxy.example:8080; HTTPS proxy.example:443; DIRECT` (the format of Electron's
     * `session.resolveProxy`); return `DIRECT` for a direct connection, or `undefined` to let the runtime
     * resolve the proxy itself, as if no callback were registered. Entry types the runtime doesn't
     * support, such as SOCKS and QUIC, are skipped.
     * `request.url` is the request target as a PAC script sees it: without credentials or fragment, and for
     * `https` and `wss` also without path and query.
     *
     * The callback decides every request that would otherwise follow ambient proxy settings: proxy
     * environment variables, `NO_PROXY` and operating-system proxy settings are not consulted unless it
     * returns `undefined`, and a failing callback fails the request rather than connecting directly.
     * Requests to loopback targets, and requests with an explicitly configured proxy, never consult it. The
     * runtime caches answers, including `undefined`, for a few seconds.
     */
    resolveProxy?: (request: NetworkResolveProxyRequest, signal: AbortSignal) => Promise<string | undefined>;
    /**
     * Returns a fresh, single-use base64 SPNEGO token without the `Negotiate ` prefix for a proxy's Negotiate
     * challenge, or `undefined` when unavailable. The runtime then does not look up Kerberos credentials
     * itself, so a missing token or a failing callback fails the request, unless the proxy also offers
     * Basic and {@link NetworkConfig.authenticateBasic} supplies credentials.
     * The SPN uses the platform-independent `service/host[@REALM]` form; validate it before issuing
     * credentials. Never log or persist tokens.
     */
    authenticateNegotiate?: (request: NetworkAuthenticateNegotiateRequest, signal: AbortSignal) => Promise<string | undefined>;
    /**
     * Returns credentials for a proxy's Basic challenge, or `undefined` when unavailable, which fails the
     * request with the proxy's challenge. Applies to requests the runtime tunnels through the proxy
     * (`https` and `wss`). The runtime remembers the answer for that proxy and uses it for later
     * connections, until the proxy rejects it; then it calls again with `request.previousRejected` set,
     * so answer with different credentials, for example by asking the user, or with `undefined`. A later
     * connection sends the answer without waiting for a challenge, unless the runtime may try Negotiate
     * with that proxy first. A connection submits at most three sets of credentials. While a call is
     * pending, other requests through that proxy wait for its answer.
     * When a proxy offers both Negotiate and Basic, the runtime prefers Negotiate and answers with Basic
     * when Negotiate is unavailable or the proxy rejects it.
     * `request.realm` comes from the proxy, so treat it as untrusted text. An empty user name also counts
     * as unavailable; the user name must not contain a colon, neither the user name nor the password may
     * contain control characters, and an omitted password means an empty one. The runtime does not time
     * the callback out: a request whose own deadline passes stops waiting, but the answer is still
     * remembered. Never log or persist credentials.
     */
    authenticateBasic?: (request: NetworkAuthenticateBasicRequest, signal: AbortSignal) => Promise<NetworkAuthenticateBasicResult | undefined>;
}
/**
 * Configuration for creating a session
 */
export type ToolResultType = "success" | "failure" | "rejected" | "denied" | "timeout";
export type ToolBinaryResult = {
    data: string;
    mimeType: string;
    type: "image" | "resource";
    description?: string;
};
export type ToolTelemetry = Record<string, Record<string, JsonValue> | undefined>;
export type ToolResultObject = {
    textResultForLlm: string;
    binaryResultsForLlm?: ToolBinaryResult[];
    resultType: ToolResultType;
    error?: string;
    sessionLog?: string;
    toolTelemetry?: ToolTelemetry;
    /**
     * Names of tools returned by a tool-search tool.
     */
    toolReferences?: string[];
};

=== GetAuthStatusResponse ===
/opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:2819
    hostDiagnostics?: HostDiagnostics;
}
/**
 * Response from auth.getStatus
 */
export interface GetAuthStatusResponse {
    /** Whether the user is authenticated */
    isAuthenticated: boolean;
    /** Authentication type */
    authType?: "user" | "env" | "gh-cli" | "hmac" | "api-key" | "token";
    /** GitHub host URL */
    host?: string;
    /** User login name */
    login?: string;
    /** Human-readable status message */
    statusMessage?: string;
}
/**
 * Types of session lifecycle events.
 */
export type SessionLifecycleEventType = "session.created" | "session.deleted" | "session.updated" | "session.foreground" | "session.background";
/**
 * Metadata payload for session lifecycle events. Not present on
 * `session.deleted` events.
 */
export interface SessionLifecycleEventMetadata {
    /** Time the session was created. */
    startTime: Date;
    /** Time the session was last modified. */
    modifiedTime: Date;
    /** Human-readable summary of the session, if available. */
    summary?: string;
}
/** Base shape shared by every lifecycle event variant. */
interface SessionLifecycleEventBase {
    /** ID of the session this event relates to. */
    sessionId: string;
    /** Session metadata (not included for `session.deleted`). */
    metadata?: SessionLifecycleEventMetadata;
}
/** Emitted when a new session is created. */
export interface SessionCreatedEvent extends SessionLifecycleEventBase {
    type: "session.created";
    metadata: SessionLifecycleEventMetadata;
}
/** Emitted when a session is deleted. The metadata field is omitted. */
export interface SessionDeletedEvent extends SessionLifecycleEventBase {
    type: "session.deleted";
    metadata?: undefined;
}
/** Emitted when a session's metadata is updated. */
export interface SessionUpdatedEvent extends SessionLifecycleEventBase {
    type: "session.updated";
    metadata: SessionLifecycleEventMetadata;
}
/** Emitted when a session is brought to the foreground (TUI+server mode). */
export interface SessionForegroundEvent extends SessionLifecycleEventBase {
    type: "session.foreground";
    metadata: SessionLifecycleEventMetadata;
}
/** Emitted when a session is moved to the background (TUI+server mode). */
export interface SessionBackgroundEvent extends SessionLifecycleEventBase {
    type: "session.background";
    metadata: SessionLifecycleEventMetadata;
}
/**
 * Discriminated union of all session lifecycle events emitted in TUI+server mode.
 * Switch on `type` to access the variant-specific metadata.
 */
export type SessionLifecycleEvent = SessionCreatedEvent | SessionDeletedEvent | SessionUpdatedEvent | SessionForegroundEvent | SessionBackgroundEvent;
/**
 * Handler for session lifecycle events.
 */
export type SessionLifecycleHandler = (event: SessionLifecycleEvent) => void;
/**
 * Typed handler for specific session lifecycle event types.
 */
export type TypedSessionLifecycleHandler<K extends SessionLifecycleEventType> = (event: Extract<SessionLifecycleEvent, {
    type: K;
}>) => void;
PS <LOCAL_PROJECT_ROOT>>
PS <LOCAL_PROJECT_ROOT>> Write-Host "Exit Code: $LASTEXITCODE"
Exit Code: 0
```
````
