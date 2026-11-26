# Isolation Policy — 承認要旨とSpike実測

2イメージ：Agent Worker（SDK/CA/PAT）、Evaluator Worker（Node、SDK不要、PATなし、network none）。HostはDocker daemonを操作、コンテナへsocketを渡さない。

| 設定 | Agent (設計案) | Evaluator (設定確認済み) |
|---|---|---|
| user | 1000:1000 | 1000:1000 |
| rootfs | read-only | read-only |
| caps / privilege | cap-drop ALL / no-new-privileges | 同左 |
| seccomp | Docker defaultを最低条件 | 同左 |
| CPU / memory | 2 / 1GiB | 1 / 512MiB |
| pids / tmp | 128 / 256MiB | 64 / 128MiB |
| swap | 追加なし | 追加なし |
| timeout | agent 120s | eval 60s |
| network | OS-enforced allowlist（未実装） | none |
| mounts | host home/socket等禁止 | 同左 |

/tmp: rw,noexec,nosuid,nodev。cleanup deadline目安30s。実装時にworkspaceの書込領域設計と容量制限を明確化。Docker buildは信頼された依存の導入のみroot、runtime非root。Agent resource valuesは未実測、Evaluator値はcgroup v2で確認、枯渇試験は未実施。親のHost watchdogでコンテナ全体kill→inspect→remove→不在確認。孤児や停止不明はabort。

認証：Fine-grained PAT Copilot Requests: Read、短期・最小権限。`github: {token, useLoggedInUser:false}`。STDINで一時転送しDocker CLI引数/コンテナ設定envに置かない。SDK内部では環境変数へ伝達され得る。専用 `/tmp/agentmeter-home`、`/tmp/agentmeter-runtime`。ログ/永続化に含めない。検証終了後にPAT失効を推奨。秘密を受領・保存しない。

Network gate: allowlist/proxyが強制され、DNS/direct/IPv6/metadata/host/loopback等の迂回の検証を実施するまでlive coding不可。具体的なCopilot endpointは実装時に公式情報と検証で確認。Spikeでのbridgeは信頼された診断・toolなしsmokeのみの例外であり、製品ポリシーにしない。禁止通信が発生したら失敗として中断。

Candidate transfer: agent停止確認後に、許可相対pathのみ、hash/size/種類検証。symlink/junction/hardlink/特殊ファイル/traversal拒否。評価inputと期待値分離、strict protocol、Host側の最終判定。候補のstdoutやTAPを単独の合格根拠にしない。
