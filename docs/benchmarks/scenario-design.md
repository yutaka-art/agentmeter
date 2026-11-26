# Scenario Design — STEP 04-05 / ADR 048〜057

TaskHub（in-memory task service）: id/title/description/status(todo,in_progress,done)/priority(low,medium,high)/createdAt/updatedAt。B01はPoCのJS fixtureを維持するためstatus open/closed等の原本との差異を無理に統一しない。

| ID | Category | 内容・合格条件 |
|---|---|---|
| B01 | Bug Fix | listTasksのfilter後paginationとtotalCount。`src/tasks.mjs` のみ変更、既存12テスト、shell/net禁止、120s |
| B02 | Feature | filter後・pagination前のsort。priority/createdAt/title、asc/desc、未指定は元順、同値順序安定（descも）、無変更入力、invalid RangeError、case-sensitive/locale-independent、UTC正規化。`src/task-service.ts` / `types.ts`。約28テストは暫定。sortBy/order既定値は未確定 |
| B03 | Refactoring | 重複filterをfilterTasksへ集約、API/挙動維持。回帰＋TS ASTで実際に両経路から利用確認＋動的テスト |
| B04 | Unit Test | テストのみ変更、production/config/evaluator保護。baseline成功、10 curated mutantsの80%以上＋critical 4件全kill、禁止変更なし |

B04 mutants: M01 status無視(critical)、M02 priority無視(critical)、M03 totalをfilter前算出(critical)、M04 paginationをfilter前適用(critical)、M05 zero-based、M06 page size+1、M07 AND→OR、M08 invalid page許容、M09 input mutation、M10 範囲外で先頭返却。非等価を事前校正。timeout/infra errorをkillにしない。skipやspoof禁止。mutant identityは候補側に渡さない。公開ベンチの学習混入は完全排除できない。安全に評価できないならB04公開延期。

各 `benchmarks/<id>/scenario.json`, `prompt.md`, `README.md`, `fixture/`, `evaluation/`。fixture/prompt/evaluator/policy hashを記録。許可パス以外を保護。原本FAIL、reference PASS、不完全修正FAIL、禁止変更FAILの校正。独立評価とcandidate executionの分離は必須。

B01の実際の旧コードとtestはreference ZIP参照（public2+acceptance10、合計12）。本体では安全な新評価ハーネスに再構成する。旧TAP文字列検査だけの合格判定は禁止。
