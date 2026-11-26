# Phase 05 STEP 05-01 Isolation Technical Spike — 2026-11-26

8実行検証PASSED、09最終GO Owner承認済み。対象Windows Docker Desktop Linux amd64。製品の隔離保証ではない。

| STEP | 実測 | 結果 |
|---|---|---|
| 01 | Docker Desktop 4.100.1、Engine/CLI29.9.3、API1.56、desktop-linux、WSL2.6.1/kernel6.6.87.2-1、Compose5.7.1 | PASS |
| 02 | node:22-bookworm-slim、Node22.23.5 Linux x64 | PASS |
| 03 | UID/GID1000、root ro、tmp writable、CapEff0、NoNewPrivs1、Seccomp2、only lo（network none） | 7/7 |
| 04 A | SDK 2.0.1 build/import、exports | 5/5 |
| 04 B | CopilotClient + RuntimeConnection.forDefault、stop | 4/4 |
| 04 C | start/ping/stop offline、63/2/7ms、protocolVersion4 | 4/4 |
| 05 A/B | API/型宣言調査（添付ログ3/4） | PASS |
| 05 C | explicit PAT認証、30 models、cleanup | PASS after CA fix |
| 06 | 固定モデルsmoke、tool0、usage1 | 9/9 |
| 07 | buggy FAIL / correct PASS、Host assertion | 2/2 |
| 08 | resource values、timeout、force stop/remove | 8/8 |
| 09 | Owner GO for implementation | approved; public release NO-GO |

## 固定イメージ
base: `node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb`。
SDK image v0.1.0: `sha256:764877a0757f41e9d6163fe08f4fef3621cb25daa872f994afdf1aa836c1366b`。
CA追加 image v0.1.1: manifest list `sha256:40dfb54e7150731f34a90c3280a42bcdfabbbce634c359a8e0a1c84124b8e4d4`（ローカルbuild digest、registry公開なし）。

原本Dockerfileの復元：
```dockerfile
FROM node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb
WORKDIR /opt/agentmeter
RUN npm init -y \
 && npm install --save-exact --no-audit --no-fund @microsoft/copilot-sdk@2.0.1
COPY probe.mjs ./
USER 1000:1000
CMD ["node", "probe.mjs"]
```
CA fix:
```dockerfile
FROM agentmeter-sdk-spike:0.1.0
USER root
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates \
 && update-ca-certificates \
 && rm -rf /var/lib/apt/lists/*
USER 1000:1000
```
Build exit0、追加ca-certificates 20250419~deb12u2、libssl3/openssl 3.0.22-1~deb12u2、148 CA、/etc/ssl/certs/ca-certificates.crt 222073 bytes。debconf warningは非対話環境のfallbackでbuild成功。元probe.mjsは未取得。本体Dockerfileはlockfile・再現可能性・scanを別途実装する。

## 認証障害の切り分け
| 条件 | REST /user | SDK auth | Models |
|---|---|---|---|
| v0.1.0 inprocess設定 | 200 | Not authenticated | 未実施 |
| v0.1.0 stdio設定 | 200 | Not authenticated | 未実施 |
| v0.1.1 stdio設定 | 200 | token / authenticated | 30 |

PATは同一、権限Copilot Requests Read。CA/SSL依存追加で解決、CA単独原因とは厳密に分離不能。実際のtransport未観測、CA追加後inprocess未検証。SDK type宣言で `github.token`, `useLoggedInUser:false`, `getAuthStatus`, `listModels`, `NetworkConfig`確認。SDK内部env伝達あり。Proxy callbackはloopback/explicit proxy対象外。

## Smoke（現スレッド直接確認）
`gpt-6.2-sol` requested=observed、prompt `Reply with exactly OK and nothing else.`、duration2780ms、input3052/output5、usage1/tool start0、responseMatched=true、auth/model/session/inference/usage/model/no tools/cleanup全9 true、exit0。過去Windows G smoke2437msとはpromptや条件差あり、差343msをDocker overheadと断定しない。Nano AIU未取得。network bridge、allowlist未実装、生成コードなし。

## Independent evaluator（直接確認）
Node base、network none、read-only/nonroot/cap-drop/no-new-privileges/tmp128MiB、候補とrunnerをstdin。入力task id1 todo, id2/3 done、status done、page1/limit1。Buggy total3/id1→FAIL、Correct total2/id2→PASS、Hostで比較、2/2成功。固定の小規模例のみ、完全B01・悪意あるspoof対策未検証。

## Resource / stop（直接確認）
Evaluator cgroup v2 cpu quota/period=1、memory.max536870912、memory.swap.max0、pids.max64、tmp statfs134217728。5/5、exit0。`timeout --kill-after=2s 3s node -e "while (true) {}"` exit124。Host `docker kill --signal KILL` → `docker wait`137、inspect Running=false、rm成功。8/8。枯渇/子プロセス/timeout偽装/孤児対策は本体で検証。

## 追加課題
IMP048〜055、egress強制、Agent resource実測、credential leak/residual、protected transfer、candidate protocol、platform、CI。認証時のbridgeを製品実行設定としない。Live codingはGuard合格後のみ。再現コードの主要部分は [spike-reproduction.md](spike-reproduction.md)。
