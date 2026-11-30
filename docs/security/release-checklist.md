# Release Gate

> 2026-11-30：Owner が公開 GO（GitHub リポジトリの public 化と npm 公開）。判断と根拠は [release-readiness.md](../development/release-readiness.md) の「公開判断」。

以下を満たしたとOwnerが確認するまでnpm publish/public repo/live codingの公開機能を承認しない。開発GOと公開GOは別。

- [ ] 全P0要件・必要な安全テストが完了、重大/高リスクの未解決なし。
- [ ] OS隔離、allowlistと迂回防止、認証漏洩、停止、transfer、評価の偽装対策を実測。
- [ ] 対応OSごとの実測結果と未対応の扱い明記。
- [ ] B01〜04の校正・評価（延期対象は公開スコープから明示除外）。
- [ ] PoC10 coding試行のcost reconciliation一致・原始データ照合。欠損/不完全のテスト。
- [ ] CI/test/build、npm pack/install/CLI動作、dependency/container/SBOM scan。
- [ ] npm名/商標/OSSライセンス、依存の配布可否、README/SECURITY/CONTRIBUTING/CODE_OF_CONDUCT/SUPPORT/CHANGELOG/third-party notices。
- [ ] npm公開権限、OIDC trusted publishing/staged publishingの現行利用可否確認、検証済みtarball・承認されたrefのみ。
- [ ] shareable reportから秘密/パス/原文の除外、通信なし、XSS/CSV検証。
- [ ] Ownerによる明示的な公開GO。

CI構想：Win/Linux/macOS × Node22/24、Linux Docker security job。通常CIでlive AIなし、forkにsecretなし。manual live jobはprotected ref/予算/承認。ActionsはSHA固定、read権限既定、publishは分離job。Dependabot/CodeQL/audit/SBOM/container scan。npm pack許可リスト dist/benchmarks/schemas/templates/sandbox/README/licenses、結果/PoC/秘密/内部資料を除外。配布機能・ポリシーの現行仕様は実装時に検証。
