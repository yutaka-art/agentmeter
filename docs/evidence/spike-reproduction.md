# Spike Reproduction Notes — 検証済み設定の要点

履歴参照用。製品実行手順ではない。PATを要求・出力・保存しない。オフライン設定検証は安全なローカルDocker環境で実行する。以下のPowerShellは前回手順から主要部分を抽出したもので、このパッケージ作成時に再実行はしていない。

```powershell
$Image = 'node@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb'
$Probe = @'
const fs = require('node:fs');
const read = name => fs.readFileSync('/sys/fs/cgroup/'+name,'utf8').trim();
const [quota,period]=read('cpu.max').split(' ').map(Number);
const tmp=fs.statfsSync('/tmp');
const checks={cpu:quota/period===1,memory:Number(read('memory.max'))===536870912,swap:Number(read('memory.swap.max'))===0,pids:Number(read('pids.max'))===64,tmp:tmp.bsize*tmp.blocks===134217728};
console.log(JSON.stringify(checks));
process.exitCode=Object.values(checks).every(Boolean)?0:1;
'@
$Probe | docker run --rm -i --pull never --network none --read-only `
  --user 1000:1000 --cap-drop ALL --security-opt no-new-privileges=true `
  --cpus 1 --memory 512m --memory-swap 512m --pids-limit 64 `
  --tmpfs /tmp:rw,noexec,nosuid,nodev,size=128m $Image node -
Write-Host "Exit Code: $LASTEXITCODE"
```

SDK診断・smoke構成（抜粋、ネットワーク付き実行コマンドは意図的に省略）：
```ts
const token = readFileSync(0,'utf8').trim();
const client = new CopilotClient({
  mode:'empty',
  runtime:RuntimeConnection.forDefault({baseDirectory:'/tmp/agentmeter-runtime'}),
  github:{token,useLoggedInUser:false}
});
await client.start();
const auth = await client.getAuthStatus();
const models = await client.listModels();
// auth.isAuthenticated/model IDを検証してから以下へ。
const session = await client.createSession({model:'gpt-6.2-sol',tools:{availableTools:[]}});
// assistant.usage、tool.execution_startを購読してからsendAndWait。
const response = await session.sendAndWait({prompt:'Reply with exactly OK and nothing else.'});
// response.data.content、観測model、usage、tool countを検証。
await session.disconnect();
const errors = await client.stop(); // Array.isArray(errors) && errors.length===0を確認
```
上記は抜粋。実コードではtry/finally、deadline、秘密除去、cleanupとstop確認必須。履歴では HOME=/tmp/agentmeter-home、COPILOT_SDK_DEFAULT_CONNECTION=stdio、tmpfs128MiB、read-only、nonroot、cap drop、no-new-privileges、bridge（一時診断のみ）を使用。再推論はOwner明示同意と適切な境界が必要。SDK型定義ログは同ディレクトリ参照。
