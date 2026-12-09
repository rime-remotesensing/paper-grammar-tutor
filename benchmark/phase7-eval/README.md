# Phase 7 評価（日本語訳・語彙・表現・文法解説）

結果と結論は `REPORT.md` に、既知の制約は `KNOWN-LIMITATIONS.md` にあります。

| ファイル | 内容 |
| --- | --- |
| `../safety-eval/cases-phase7.ts` | 開発用（`PHASE7_DEV`、22 件）と最終評価用（`PHASE7_FINAL`、24 件）。実論文の文と、構文の例として作成した文（`constructed`）。各ケースの期待値（表現、語彙の意味、複合語、品詞） |
| `../safety-eval/learning-run.ts` | Phase 3 の学習支援ランナー。`--set phase7-dev`/`phase7-final`、`--model`、`PGT_RECORD_RAW=1`（LLM の生出力を記録）を追加 |
| `../safety-eval/score-phase7.ts` | 採点と、二つの実行の並列比較（review） |
| `learning-check.ts` | 製品アプリで、通常画面と Floating Analysis の語彙・訳・表現・読み方を確認 |
| `results/` | 本報告の測定結果。LLM の生出力と絶対パスは除いています |

## 再現手順

```sh
# 製品の Stanza（8010）と Ollama（11434）に対して、src のスナップショットを実行する
VITE_PGT_STANZA_MODEL=accurate-dep node --no-warnings benchmark/safety-eval/learning-run.ts --variant phase3 \
  --src <src> --set phase7-dev --out <out.jsonl> [--model qwen3:8b]
node --no-warnings benchmark/safety-eval/score-phase7.ts --runs base=<a.jsonl>,new=<b.jsonl> --out <score.json> --review <review.md>
node --no-warnings benchmark/phase7-eval/learning-check.ts --url http://127.0.0.1:5173 --out <out.json>
```
