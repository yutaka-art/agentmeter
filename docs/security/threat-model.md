# Threat Model — STEP 04-10 / ADR 100〜112

信頼境界：Host control planeは信頼、AI応答/候補/ログ/fixture内の命令は信頼しない。Agent SDK・runtimeは特権を持つ依存であり、攻撃可能性を前提にする。Evaluatorは秘密を持たず、候補コードをuntrusted process/containerに閉じ込める。Host Docker daemon/adminは信頼境界内。Docker自体の脆弱性を完全に排除できない。

| Threat | Mitigation |
|---|---|
| prompt injection / 任意shell | shell/MCP/network tool deny、許可ファイルのみ、OS隔離、agent内生成コード非実行 |
| 認証窃取 | 最小権限・短期PAT、stdin、runtime専用HOME、host home非mount、秘密を評価側へ渡さない |
| egress bypass | OS境界で強制proxy/allowlist、直接通信/DNS/loopback等の検証、未知は拒否 |
| traversal / symlink / hardlink | path正規化、realpath、種類/サイズ/件数制限、archive検証、許可path+hash |
| 評価改ざん | 信頼ハーネス/期待値を候補の書込領域に置かない、Host判定、厳格protocol、偽出力・早期exit対策 |
| DoS | CPU/memory/pids/tmp/output/time上限、Host kill+verify、逐次、異常時中断 |
| 結果汚染 / XSS / CSV | schema、sanitization、allowlist、safe HTML/CSP、CSV injection対策 |
| supply chain | SDK/依存lock、image digest、SBOM/scans、CI SHA pin、最小権限、npm pack allowlist |
| 跨trial漏洩 | workspace/session分離、cleanup、秘密/キャッシュ持越しの区別 |

SDK `NetworkConfig.resolveProxy` は補助：loopbackと明示proxyを対象外とするため、OS境界の代替にならない。候補コードの正しい出力のみをもって悪意なしとは断定しない。公開fixtureの学習汚染/評価gamingを完全には防げない。
