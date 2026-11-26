# Post-spike decision records — 正式ADR採番未確定

2026-11-26 STEP05-01のGO承認を反映した記録。以下は正式ADR-121以降として割り当てない。

| Decision | Rationale | Status |
|---|---|---|
| Docker architecture維持 | 8項目の基礎検証成立 | Owner GO済み |
| Fine-grained PAT Copilot Requests Read | explicit tokenでauth/list/smoke成功、host home不要 | 採用方針 |
| CA certificates必須 | 追加前はREST200/SDK未認証、追加後SDK認証成功 | 採用方針。libssl3/openssl同時導入 |
| STDIO設定を暫定基準 | CA追加後のこの設定で成功 | 実transport/FFI再検証未実施 |
| independent host judgment | buggy FAIL / correct PASS | 基礎成立、偽装耐性未検証 |
| host kill + cleanup | exit137/Running=false/remove成功 | 基礎成立、製品watchdog未実装 |
| public gate維持 | bridge/allowlist未実装などP0残存 | 公開未承認 |
