# Source log 03

元ファイル：貼り付けたテキスト（1）(3).txt。ローカルパス・認証情報パターン・メールアドレスの簡易マスキング済み。原文照合用の履歴であり公開用ではない。

````text
実行結果を共有します
```
PS <LOCAL_PROJECT_ROOT>> $Probe = @'
>> import { readdirSync, readFileSync } from 'node:fs';
>> import { join } from 'node:path';
>>
>> const root = '/opt/agentmeter/node_modules/@microsoft/copilot-sdk';
>>
>> const pattern =
>>   /\b(useLoggedInUser|gitHubToken|githubToken|tokenProvider|getAuthStatus|listModels|GitHubAuthOptions|GitHubOptions|github)\??\s*[:(]/;
>>
>> function scan(dir) {
>>   for (const entry of readdirSync(dir, { withFileTypes: true })) {
>>     const path = join(dir, entry.name);
>>
>>     if (entry.isDirectory()) {
>>       if (entry.name !== 'node_modules') scan(path);
>>       continue;
>>     }
>>
>>     if (!/\.d\.(ts|mts|cts)$/.test(entry.name)) continue;
>>
>>     const lines = readFileSync(path, 'utf8').split('\n');
>>
>>     for (let i = 0; i < lines.length; i++) {
>>       if (!pattern.test(lines[i])) continue;
>>
>>       console.log('\n--- ' + path + ':' + (i + 1) + ' ---');
>>       console.log(
>>         lines.slice(Math.max(0, i - 3), i + 5).join('\n')
>>       );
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

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/client.d.ts:342 ---
    /**
     * Get current authentication status
     */
    getAuthStatus(): Promise<GetAuthStatusResponse>;
    /**
     * Lazily starts the client or joins its current startup. Await the observed
     * attempt directly so its failure cannot turn into a retry within this request.
     */

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/client.d.ts:363 ---
     * @throws Error if startup fails, the connection is retired, or shutdown is in
     *     progress (when no custom handler is set)
     */
    listModels(): Promise<Model[]>;
    /**
     * Send the `connect` handshake (carrying the optional token) and verify the
     * server's protocol version. Falls back to `ping` against legacy servers
     * that don't implement `connect`.

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/decisions.d.ts:17 ---
    /** Account to ask as; see `DecisionsAskRequest.selectionId`. */
    selectionId?: string;
    /** GitHub token to ask as; see `DecisionsAskRequest.gitHubToken`. */
    gitHubToken?: string;
    /** Decision model id; the runtime default when omitted. */
    model?: string;
    /** Probability at or above which the answer counts as yes. Defaults to 0.5. */
    threshold?: number;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/decisions.d.ts:52 ---
     * The decision models the account can call: `models.list`'s `decisionModels`,
     * or an empty list when the runtime does not report them (the feature is off).
     */
    listModels(request?: ModelsListRequest, options?: DecisionCallOptions): Promise<DecisionModelInfo[]>;
    /** Asks every question in `request` and returns the answers, also indexed by name. */
    ask(request: DecisionsAskRequest, options?: DecisionCallOptions): Promise<DecisionsAskResultWithNames>;
    /** Asks one yes/no question about `context`, which may be plain text or a structured context. */
    yesNo(question: string, context: string | DecisionContext, options?: YesNoOptions): Promise<YesNoResult>;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:8823 ---
    /**
     * GitHub token accepted for compatibility with existing SDK clients. When provided, resolves this token instead of using the current account.
     */
    gitHubToken?: string;
}
/**
 * Quota usage snapshots for the resolved user, keyed by quota type.
 *

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:15231 ---
    /**
     * GitHub token to ask as. When provided, it is used instead of the current account or `selectionId`.
     */
    gitHubToken?: string;
    /**
     * Decision model id from `models.list` `decisionModels`. When omitted, the runtime uses its default decision model for the account.
     */
    model?: string;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:21103 ---
    /**
     * GitHub token to resolve instead of the current account. The call fails when the token cannot be resolved.
     */
    gitHubToken?: string;
    /**
     * Embedding client identity for server policy requests, as in session creation. Omit for the CLI identity.
     */
    clientName?: string;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:25364 ---
    /**
     * GitHub token accepted for compatibility with existing SDK clients. When provided, resolves this token instead of using the current account.
     */
    gitHubToken?: string;
    /**
     * When true, replaces the display names of preview and hidden models with `Hidden Model N`, and masks their promotion and data-retention text. Model ids are unchanged.
     */
    streamerMode?: boolean;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:33509 ---
    /**
     * GitHub integration and session credentials.
     */
    github?: SessionOpenGitHubOptions;
    /**
     * Host-injected session policy.
     */
    policy?: SessionOpenPolicyOptions;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:35803 ---
    /**
     * GitHub integration and session credentials.
     */
    github?: SessionUpdateGitHubOptions;
    /**
     * Agent definitions, selection, and source filters.
     */
    agents?: SessionUpdateAgentOptions;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:42193 ---
    /**
     * GitHub token accepted for compatibility with existing SDK clients. When provided, resolves this token instead of using the current account.
     */
    gitHubToken?: string;
    /**
     * When true, replaces the display names of preview and hidden models with `Hidden Model N`, and masks their promotion and data-retention text. Model ids are unchanged.
     */
    streamerMode?: boolean;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/generated/rpc.d.ts:48091 ---
    network?: NetworkHandler;
    llmInference?: LlmInferenceHandler;
    gitHubTelemetry?: GitHubTelemetryHandler;
    gitHubToken?: GitHubTokenHandler;
    entraToken?: EntraTokenHandler;
    uiThread?: UiThreadHandler;
    installations?: InstallationsHandler;
}

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:272 ---
/** Entra application and optional host-owned acquisition. @experimental */
export interface EntraAuthOptions extends EntraAuthConfig {
    /** Host-owned acquisition; omission retains built-in runtime authentication. @experimental */
    tokenProvider?: EntraTokenProvider;
}
export interface CopilotClientOptions {
    /**
     * Host application's Microsoft Entra registration, shared by its sessions.

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:307 ---
    network?: NetworkConfig;
    installations?: ClientInstallationOptions;
    observability?: ClientObservabilityOptions;
    github?: ClientGitHubOptions;
    models?: ClientModelOptions;
    /**
     * Custom session filesystem provider.
     * When provided, the client registers as the session filesystem provider

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:1945 ---
}
/**
 * Model-defined reasoning effort for models that support it.
 * Use client.listModels() to discover supported values; BYOK providers can define additional levels.
 */
export type ReasoningEffort = string;
/**
 * Context window tier for the session. "long_context" pins the session to the

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:2324 ---
    systemMessage?: SystemMessageConfig;
    agents?: SessionAgentOptions;
    skills?: SessionSkillOptions;
    github?: SessionGitHubOptions;
    filesystem?: SessionFilesystemOptions;
    execution?: SessionExecutionOptions;
    instructions?: SessionInstructionOptions;
    git?: SessionGitOptions;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:2988 ---
     * tokens (COPILOT_GITHUB_TOKEN, GH_TOKEN, GITHUB_TOKEN) are ignored.
     * @default true (but defaults to false when github.token is provided)
     */
    useLoggedInUser?: boolean;
    /**
     * Experimental. Receives GitHub telemetry events the runtime forwards to
     * this connection. When set, the client opts each session it creates or
     * resumes into telemetry forwarding and dispatches each

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:3005 ---
export interface ClientModelOptions {
    /**
     * Custom handler for listing available models.
     * When provided, client.listModels() calls this handler instead of
     * querying the runtime. Useful in BYOK mode to return models
     * available from your custom provider.
     */
    onListModels?: () => Promise<Model[]> | Model[];

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:3064 ---
    /**
     * Reasoning effort level for models that support it.
     * Only valid for models where capabilities.supports.reasoningEffort is true.
     * Use client.listModels() to check supported values for each model.
     */
    reasoningEffort?: ReasoningEffort;
    /**
     * Reasoning summary mode for models that support configurable reasoning summaries.

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:3480 ---
     * and whether this is the initial acquisition or a refresh. Its opaque
     * registration ID remains internal to the SDK.
     */
    tokenProvider?: GitHubTokenProvider;
    /**
     * Opt-in: when true, the runtime self-fetches enterprise managed settings
     * (bypass-permissions policy) at session bootstrap using the session's
     * `github.token`. Requires {@link SessionOptionsBase.github.token} to be set;

--- /opt/agentmeter/node_modules/@microsoft/copilot-sdk/dist/types.d.ts:3504 ---
     * and whether this is the initial acquisition or a refresh. Its opaque
     * registration ID remains internal to the SDK.
     */
    tokenProvider?: never;
} | {
    /**
     * GitHub token for per-session authentication.
     * When provided, the runtime resolves this token into a full GitHub identity
PS <LOCAL_PROJECT_ROOT>>
PS <LOCAL_PROJECT_ROOT>> Write-Host "Exit Code: $LASTEXITCODE"
Exit Code: 0
PS <LOCAL_PROJECT_ROOT>>
```
````
