# PLaMo の生成物を含むファイル（Built with PLaMo）

このディレクトリの一部のファイルには、株式会社Preferred Networks の翻訳モデル PLaMo 3 Translate 2B（GGUF Q4_K_M）の出力（PLaMo Community License でいう「生成物」）が含まれます。英語の原文と、PLaMo による日本語訳などです。

**これらの生成物を使って学習したモデルには、PLaMo Community License の条件が適用されます**（同ライセンス第5条第3項・第4項）。

- ライセンス原文：<https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF/blob/main/LICENSE/ja>（英語版は `LICENSE/en`）。
- 製品ブランチでは `licenses/plamo/` に原文を保存しています。
- この表示は Paper Grammar Tutor のライセンス（AGPL-3.0-only）とは別のものです。

## 該当するファイル

| ファイル | 含まれる生成物 |
| --- | --- |
| `plamo/`（このディレクトリ以下のすべて。実在する論文の文を含む dev／final の記録は `benchmark/local-data/phase7-eval/results/plamo/` にのみあります） | 用語セット・Phase 7 dev の原文に対する PLaMo の全文訳と用語の訳。製品の処理を通した結果（`track/`、`track-warm/`） |
| `plamo-phase7-dev.jsonl`（`benchmark/local-data/phase7-eval/results/` にのみあります） | Phase 7 dev の 22 文を、製品の処理（Qwen + PLaMo）で解析した記録。参考訳と専門用語の訳が PLaMo の出力 |
| `browser-check-plamo.json`、`browser-check-plamo-license.json`、`fallback-retry-check.json` | 実際の画面に表示された参考訳と語彙。参考訳と専門用語の訳が PLaMo の出力（`fallback-retry-check.json` の手順 1 は Qwen の出力） |
| `../PLAMO-REPORT.md` | 評価結果のなかで引用した PLaMo の訳 |

上記以外の結果ファイルは、Qwen など PLaMo 以外の出力だけを含みます。PLaMo 導入前の資産（`../REPORT.md`、`../TERMS-REPORT.md`、`../../safety-eval/cases-phase7-terms.ts`）に PLaMo と同じ訳語が現れる場合がありますが、それらは評価用に事前に書いた正解候補で、PLaMo の出力ではありません。
