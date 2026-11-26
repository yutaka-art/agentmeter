# docs/ の出典区分

| 区分 | ファイル | 扱い |
|---|---|---|
| 原本（Handover Package v1.0、2026-11-26、無変更コピー） | `docs/adr/`, `docs/architecture/`, `docs/benchmarks/`, `docs/evidence/`, `docs/security/`, `docs/product-vision.md`, `docs/requirements.md`, `docs/development/{backlog,bootstrap,implementation-plan,test-strategy}.md`, `docs/handover/HANDOVER_README.md`（元 README.md）, `docs/handover/HANDOVER_PROMPT.md`, ルートの `AGENTS.md` / `PROJECT_CONTEXT.md` | 承認済み設計の復元資料。変更は提案→Owner承認→ADR |
| 原本を更新 | ルートの `PROJECT_STATUS.md` | STEP完了ごとに更新（差分は Git 履歴で確認） |
| 新規（STEP 05-02） | `README.md`, `LICENSE`, `docs/development/bootstrap-decisions.md`, `docs/handover/README.md` | 新しい判断は「提案」として記録。正式ADR番号は付与しない |

参考 PoC ZIP（`reference/agentmeter-poc-v0.1.0.zip`）は repo に取り込まない（`.gitignore` で除外、npm 配布対象外）。
