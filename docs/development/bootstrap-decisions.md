# STEP 05-02 Bootstrap — 実装上の判断（提案、正式ADR採番なし）

承認済み設計（ADR 001〜024 の範囲、system-design.md、cli-reference.md）を変えずに、Bootstrap で具体化が必要だった点を記録する。**Owner承認済み**と明記したもの以外は提案扱い。

| # | 判断 | 理由 | 状態 |
|---|---|---|---|
| B-1 | 実装先 `C:\Project\GitHub\_Original\agentmeter` を新規作成し、ローカル `git init`（branch `main`、remote なし） | 既存フォルダなし。push は別承認 | Owner承認済み（2026-11-26） |
| B-2 | devDependencies を npmjs.org から取得し厳密固定、lockfile を管理 | AGENTS: 確定した依存は lockfile 管理 | Owner承認済み（2026-11-26） |
| B-3 | Node 24.14.1 で検証、Node 22 は未検証として記録。`engines: ^22.13.0 \|\| ^24.0.0` | ローカルに Node 22 なし。22.13 は ESLint 10 の下限 | Owner承認済み（2026-11-26） |
| B-4 | TypeScript **6.0.3**（7.x ではない） | typescript-eslint 8.x の peer が `<6.1.0` | 提案 |
| B-5 | 2週間以内に公開された版は避ける（eslint 10.14.0、typescript-eslint 8.72.1、@types/node 22.20.5） | サプライチェーン上の慎重策 | 提案 |
| B-6 | `@types/node` は 22 系 | 対象下限 Node 22 の API に型を合わせる | 提案 |
| B-7 | 未実装コマンドと未知コマンドは exit **2** | cli-reference に「未実装」の専用コードがないため、既存の 2（invalid configuration/usage）を暫定使用。新コードは追加しない | Owner一任により確定（2026-11-26） |
| B-8 | 引数なし・`help`・`-h/--help` はヘルプを stdout に出し exit 0。`--version` のみ（`-v` は将来の verbose と衝突し得るため割り当てない） | 一般的な CLI 慣習 | 提案 |
| B-9 | レイヤ境界は ESLint `no-restricted-imports` とテスト（`tests/architecture.test.ts`）の二重で検査 | bootstrap 合格条件「domain が SDK/FS/Docker に依存しない」 | 提案 |
| B-10 | テストは `tsc` で `.test-dist/` にコンパイルして `node --test` 実行（type stripping 不使用） | Node 22/24 で同一挙動、追加依存なし | 提案 |
| B-11 | npm `files` は `dist` のみ、`private: true` | 公開未承認。benchmarks/schemas 等は該当 STEP で追加 | 提案 |
| B-12 | LICENSE は MIT、権利者 `yutaka-art` | Owner指定（bootstrap.md 手順4）。npm名/商標の確認は release gate で別途 | Owner承認済み（2026-11-26） |

## 残存事項
- `npm audit`：dev 依存（eslint / typescript-eslint 経由の minimatch）に moderate 8件。修正版は公開から2週間未満のため B-5 により据え置き。配布物には含まれない（Owner了承 2026-11-26）。2026-11-30 以降に eslint 10.15.x / typescript-eslint 8.73.x 以降 への更新を別途提案する。
- Node 22、Linux/macOS は未検証。
