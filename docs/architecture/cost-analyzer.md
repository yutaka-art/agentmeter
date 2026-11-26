# Cost Analyzer — STEP 04-07 / ADR 068〜078

Reported（SDK報告値）、Recalculated（検証された規則）、Estimated（推定）を別保持。Nano AIUは整数文字列/BigIntで扱い、浮動小数誤差なし。Premium requestや通貨とは別単位で、根拠なし換算しない。

PoCで実測一致した通常料金の経験則：
```
(uncachedInput * 200 + cacheRead * 10 + cacheWrite * 250 + output * 1000) * 1000
```
全10 coding trialで一致。一般的な公式料金式として断定しない。適用はper-callの料金区分。累積tokenでlong context判定しない。1h cache/long contextの再計算は裏付けまでP1。reasoning二重加算禁止。multi-modelは重複しない既知内訳だけ。

calculation status calculated/incomplete/unsupported/invalid、applicability verified/empirical/unknown、rule/version/unit/total/breakdown/warnings。reconciliation matched/mismatch/incomplete/unsupported/unavailable/invalid、signed diff、exact tolerance=0。reportedを上書きしない。

cache ratioは意味と分母を定義、不明/0はnull。expiryから実際のreuseを断定しない。費用/成功は全attempted（失敗・除外含む）の同一unit/provider/sourceの完全費用 ÷ eligible passed。0成功や不完全ならnull。known subtotalを真のtotalと呼ばない。

P1 hypothetical simulator（仮定明示）、P2 Pareto/advisor。Cost driverの差分は絶対値で示し、因果を断定しない。実測例はevidence/technical-poc-results.md。
