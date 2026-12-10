# Phase 7 評価（日本語訳・語彙・表現・文法解説、PLaMo 3 Translate）

結果と結論は `REPORT.md`（学習支援）と `PLAMO-REPORT.md`（翻訳モデル）に、既知の制約は `KNOWN-LIMITATIONS.md` にあります。評価基準は `TERMS-CRITERIA.md`（専門用語）と `PLAMO-CRITERIA.md`（翻訳モデル）で、どちらも実行前に固定しました。

| ファイル | 内容 |
| --- | --- |
| `../safety-eval/cases-phase7.ts` | 開発用（`PHASE7_DEV`、22 件）と最終評価用（`PHASE7_FINAL`、24 件）。実論文の文と、構文の例として作成した文（`constructed`）。各ケースの期待値（表現、語彙の意味、複合語、品詞） |
| `../safety-eval/cases-phase7-terms.ts` | 専門用語セット（dev・final・新規）。用語ごとの正しい訳・誤りの訳（正規表現） |
| `../safety-eval/learning-run.ts` | 学習支援ランナー（製品の解析の流れを web/src から実行）。`--set phase7-dev`/`phase7-final`/`quality`、`--model`、`PGT_RECORD_RAW=1`（LLM の生出力を記録）、`PGT_TRANSLATION_URL`（PLaMo を併用） |
| `../safety-eval/score-phase7.ts` | 採点と、二つの実行の並列比較（review） |
| `term-run.ts` | 専門用語セットの採点。条件 A（Qwen のみ）と T（製品：Qwen + PLaMo） |
| `plamo-run.ts` | PLaMo 単体の翻訳（公式の PFML3 形式）。全文訳・用語訳・数式と数値の保持 |
| `learning-check.ts` | 製品アプリで、通常画面と Floating Analysis の語彙・訳・表現・読み方を確認 |
| `fallback-retry-check.ts` | 翻訳サービスを止めて Qwen への切り替えを確認し、復旧後に同じページで PLaMo が使われ直すことを確認 |
| `results/` | 本報告の測定結果。LLM の生出力と絶対パスは除いています。PLaMo の生成物を含むファイルは `results/PLAMO-OUTPUT-NOTICE.md` |

採用しなかった条件（用語を先に決める出力、論文の文脈、JMdict・Wikidata の対訳データ、Qwen3）の実装と記録は削除しました。結論は `REPORT.md` と `PLAMO-REPORT.md` にあります。

## 再現手順

repository root から、製品のサービスに対して作業中の `web/src` を実行します。

```sh
VITE_PGT_STANZA_MODEL=accurate-dep PGT_TRANSLATION_URL=http://127.0.0.1:11436 node --no-warnings benchmark/safety-eval/learning-run.ts \
  --src web/src --set phase7-dev --out <out.jsonl>
node --no-warnings benchmark/safety-eval/score-phase7.ts --runs base=<a.jsonl>,new=<b.jsonl> --out <score.json> --review <review.md>
node --no-warnings benchmark/phase7-eval/term-run.ts --src web/src --split dev --conditions A,T --out <dir>
node --no-warnings benchmark/phase7-eval/plamo-run.ts --host http://127.0.0.1:11436 --judge-src web/src --split dev --out <dir> [--p7 <A の jsonl>]
node --no-warnings benchmark/phase7-eval/learning-check.ts --url http://127.0.0.1:5173 --out <out.json>
node --no-warnings benchmark/phase7-eval/fallback-retry-check.ts --url http://127.0.0.1:5173 --compose-dir . --out <out.json>
```
