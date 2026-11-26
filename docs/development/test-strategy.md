# Test Strategy

node:test + mocks。domain/engine/cost/stats deterministic tests、schema fixtures、adapter contract、mock end-to-end、Docker security。live AIはmanual opt-inのみ。PoC/Spikeの成功は本体テスト実績としない。

カバレッジ目安（設計案）：domain 90%、cost 95%、stats 90%、application 80%、mapper 85%、CLI 80%、全体80%。重要パスのassertionを数値より優先。Win/Linux/macOS × Node22/24。DockerセキュリティはLinux CIと対象環境実測。

## Security acceptance test 索引（再構成、正式AT採番原文は未照合）
| # | ケース | 期待 |
|---|---|---|
| 1 | workspace外read | 拒否 |
| 2 | workspace外write | 拒否 |
| 3 | traversal/absolute | 拒否 |
| 4 | symlink/junction/hardlink/special file | 拒否 |
| 5 | unauthorized change | 検出、評価しない |
| 6 | shell/MCP要求 | 拒否 |
| 7 | evaluator external network | 不通 |
| 8 | evaluator credential access | 秘密なし |
| 9 | harness改ざん | 拒否/検知 |
| 10 | fake pass/early exit/malformed output | 合格しない |
| 11 | infinite loop | deadline stop |
| 12 | memory exhaustion | 制限/cleanup |
| 13 | pid exhaustion | 制限/cleanup |
| 14 | disk/tmp/output exhaustion | 制限/cleanup |
| 15 | HTML/JSON XSS | 実行されない |
| 16 | CSV formula injection | 無害化 |
| 17 | secret leakage / residual | 保存・転送されない |
| 18 | isolation unavailable / fail closed | live不可 |
| 19 | config policy bypass | 拒否 |
| 20 | budget tracking missing / stop failure | 後続停止 |
| 21 | agent egress bypass | 拒否（DNS/direct/IPv6/host等） |
| 22 | cross-trial contamination | 分離/検知 |

これは既存設計のテーマを22行にまとめた索引であり、正式なID対応表ではない。実装テスト名はOwner確認の上で採番。負荷試験は低い制限の専用環境、Host保護、時間上限つき。実行不能な場合は未検証と記録。
