# STEP 05-03 Domain / Schema — フィールド単位の判断（提案、正式ADR採番なし）

承認済み設計（data-model.md / agent-adapter.md / benchmark-engine.md / cost-analyzer.md / scenario-design.md、ADR 025〜078 の範囲）の概要を、実装可能なフィールドへ具体化した。設計書に明記のない選択はすべて**提案**であり、05-03 完了時に Owner がまとめてレビューする（2026-11-26 Owner 合意）。2026-11-26 のレビューで S-8 / S-11 は推奨案で承認、その他は提案のまま後続 STEP で必要に応じて見直す。

## Owner承認済み（2026-11-26）
| # | 内容 |
|---|---|
| S-0a | 本番依存 `ajv@8.20.0`, `ajv-formats@3.0.1`（厳密固定、npmjs.org） |
| S-0b | Ajv validator は `src/infrastructure/storage/`。domain は Ajv に依存しない |
| S-0c | フィールド単位の詳細は本書に提案として記録し、完了時に一括レビュー |

## 共通（schemas/common.schema.json, src/domain/common.ts）
| # | 判断 | 根拠・理由 | 状態 |
|---|---|---|---|
| S-1 | 文書ごとに `kind`（例 `agentmeter.trial-result`）と整数 `schemaVersion`（現在 1）を持つ。未知 kind・未対応版は構造検証の前に拒否 | data-model: データ種別ごとの schemaVersion、未対応版拒否、migration P1 | 提案 |
| S-2 | 欠損可能値は `{ "value": x }` または `{ "value": null, "reason": "unsupported" \| "not_collected" \| "collection_error" }`。素の `null`、理由なし null、値と理由の併記は拒否 | data-model: 欠損値は null と理由、null と 0 の区別 | 提案 |
| S-3 | Nano AIU は `^(0\|[1-9][0-9]*)$` の文字列（最大40桁）、計算は BigInt。単位は `nano_aiu` のみ | cost-analyzer: 整数文字列/BigInt、根拠なし換算禁止 | 提案 |
| S-4 | 3値は JSON の `true` / `false` / `"unknown"` | data-model: true/false/unknown | 提案 |
| S-5 | 日時は RFC 3339 かつ `Z`（UTC）必須 | B02 の UTC 正規化方針に合わせ、比較の曖昧さを除く | 提案 |
| S-6 | 安全相対パス：`[A-Za-z0-9_-]` で始まり終わるセグメントを `/` で連結、最大255。`..`・絶対・ドライブ・`\`・dot 始まり/終わり・空セグメントを拒否。Windows 予約名（CON 等）は 05-07 の storage 層で拒否 | data-model: 安全相対 path。Windows の末尾ドット除去対策 | 提案 |
| S-7 | ID 形式：experimentId は英数字始終端・`._-` 可・最大128、trialId は `trial-NNN`（3〜6桁）、scenarioId は `B\d\d`、configurationId は英数字・`_-`、modelId は英数字始まり `._:/-` 可・最大200 | 保存レイアウト `trials/trial-001/`、B01〜B04 | 提案 |
| S-8 | schema の `$id` は `https://agentmeter.invalid/schemas/<name>.schema.json`（予約 TLD、ネットワーク取得しない） | repo/npm 名が未確定のため。公開前（05-16/17）に正式 URI へ差し替え | Owner承認済み（2026-11-26、推奨案） |

## 文書別
| # | 文書 | 判断 | 状態 |
|---|---|---|---|
| S-9 | manifest | `status`: planned / running / completed / incomplete / aborted。environment は platform / arch / nodeVersion / adapter / sdkVersion(null 可) のみ | 提案 |
| S-10 | plan | strategy 4種、`seed` は整数(0〜2^32-1)か null。balanced/random は seed 必須（意味検証）。configurations/trials/scenarioIds は最大20。trial は `round` と全体 `sequence`(1..n 連番)。settings は timeout / evaluationTimeout / `cacheStrategy: natural` / requireUsage / budget(null 可)。snapshot は path + sha256 で参照 | 提案 |
| S-11 | plan | 同一 modelId の重複 configuration を拒否 | cli-reference の duplicate model 拒否、および「effort 条件を揃える」方針に対応。同一モデルの effort 比較が必要になれば別途提案 | Owner承認済み（2026-11-26、推奨案） |
| S-12 | model snapshot | modelId / displayName / vendor / provider(null 可) / capabilities(名前→supported/unsupported/unknown) / supportedEfforts(null 可)。**価格メタデータは 05-08 まで未定義** | 提案 |
| S-13 | scenario snapshot | category 4種、scenarioVersion、timeoutSeconds、allowedPaths(1件以上)、fixture/prompt/evaluator/policy の sha256、gitCommit(SHA-1/256 または null) | 提案 |
| S-14 | trial result | execution / evaluation / eligibility の3軸を `{status, reason}` で保持。表示状態（PASSED 等）は保存せず導出（05-09） | 提案 |
| S-15 | trial result | model: requested / observed[]（重複なし・観測順）/ match。match は observed から決定的に導出でき、矛盾は意味検証で拒否。match≠matched の trial は eligible 不可 | 提案 |
| S-16 | trial result | effort: requested / applied / observed / status(provider-default / applied / unsupported / unverified) | 提案 |
| S-17 | trial result | durationsMs 8項目（workspace / initialization / agent / api / usage / evaluation / cleanup / total）はすべて Observed。api は加算対象外 | 提案 |
| S-18 | trial result | artifacts は path / sha256 / sizeBytes | 提案 |
| S-19 | usage | completeness(complete/partial/missing)、inputIncludesCache / outputIncludesReasoning、totals(input/cacheRead/cacheWrite/output/reasoning)、counts(usageEvents / modelRequestsStarted / modelRequestsCompleted / toolStarts)、reportedCost、per-call の `calls[]` | 提案 |
| S-20 | evaluation | status、reason、`judgedBy: "host"` 固定、evaluatorProtocolVersion、tests(total/passed/failed)、durationMs | 提案 |
| S-21 | agent event | 設計の項目 + `kind`。type 13種、source(sdk/mock/harness)。payload は sanitized な開いた JSON object（最大100キー）。type 別の形は 05-04 で定義 | 提案 |
| S-22 | cost-analysis / summary / runs / progress の schema は対象外（05-07〜05-09） | 提案 |

## 意味検証（src/domain/benchmark/consistency.ts）
experimentId の一致、origin の一致（manifest / snapshot / trial / usage / evaluation）、plan 内の重複・参照・連番・seed・20件上限、snapshot に存在しない model/scenario、計画外 trial と plan との不一致、requested model/effort と configuration の一致、match と observed の整合、usage/evaluation/event の trial 帰属、completed ≤ started、passed+failed ≤ total、event sequence 1..n と id 一意。

## 未決・残存
- 実ファイルの読み書き、原子的保存、PoC import は 05-07。
- 旧 PoC の原始 JSON は未取得のため、imported-poc の具体的なマッピングは未定義（推測で項目を作らない）。
