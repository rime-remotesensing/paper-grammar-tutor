# 並列述語と共有要素の評価

並列された述語（We collected and analyzed the data.）の後ろにある目的語・補語・修飾語を、基本の骨格と Structure Tree がどの述語の要素として表示するかを評価します。判定の実装は `web/src/features/grammar/domain/syntax/sharedDependents.ts`、結果と判断は `REPORT.md` にあります。

| file | 内容 |
| --- | --- |
| `cases.json` | 評価文 43 件（すべて本プロジェクトで作成した英文）と期待する解釈。共有（shared 15）、個別の目的語・補語（individual 8）、共有しない並列（notShared 6）、述語の後ろの修飾語（modifier 3）、入力の種類（inputKind 3）、複数の並列を含む文（complex 8） |
| `score.ts` | `display-eval.ts` の出力を `cases.json` の期待と照合し、項目ごと・分類ごとに集計します |
| `results/raw-Bt.jsonl` | 評価文の構文解析結果（製品の Stanza 1.14.0 accurate-dep） |
| `results/before.json`、`results/after.json` | 変更前（main `22c6a11`）と変更後の表示（`display-eval.ts` の出力） |
| `results/score.json` | 変更前後の得点と、不合格の項目 |
| `results/regression.json` | 既存の評価文（開発用 294、hold-out 40、内部構造 18、Phase 6 11、Phase 7 77）での変更前後の差分の件数。実在の論文の文を含むため、件数だけを記録します |
| `browser/` | 実際の画面での確認：`browser-check.ts`（通常表示と Floating Analysis の骨格・Tree・ハイライト・読み方・展開）、`floating-screenshot.ts`、2026-12-13 の記録 `browser-check.json`、画面 `shots/` |
| `KNOWN-LIMITATIONS.md` | 既知の制約と、今回の修正に含めない別の問題 |

## 期待する解釈の書き方（`cases.json`）

- `shared`：その要素が、`by` のすべての述語に共通する目的語・補語として表示されること（Tree の `sharedScope: 'all'`）。
- `own`：その要素が、`verb` の述語の下に、その述語だけの要素として表示されること。
- `notAsserted`：述語の後ろの修飾語が、すべての述語に係ると断定されないこと（すべての述語か、最後の述語だけかは語順から決まらないため）。
- `aside`：括弧付きの補足（"(Step 1)"）が、補足として表示されること。
- `noShared` / `noSharedObject`：共有された要素（目的語）が一つも表示されないこと。
- `skeleton`：基本の骨格の 1 行目の V / O / C、文型、続く V の行の数。

期待する解釈は、新しい評価文を実行する前に AI が書いた仮の正解です（英語話者による確認はしていません）。

## 実行（repository root から）

```powershell
$R = "benchmark/results/coordination"
$env:VITE_PGT_STANZA_MODEL = "accurate-dep"
node --no-warnings benchmark/phase5-eval/display-eval.ts --src web/src --parser Bt --raw benchmark/coordination-eval/results/raw-Bt.jsonl --live http://127.0.0.1:8010 --live-out $R/raw-Bt.jsonl --cases benchmark/coordination-eval/cases.json --out $R/now.json
node --no-warnings benchmark/coordination-eval/score.ts --cases benchmark/coordination-eval/cases.json --runs after=benchmark/coordination-eval/results/after.json,now=$R/now.json --out $R/score.json
```

既存の評価文での比較は `../README.md` の「構文解析・CSR・Structure Tree」の手順で、変更前と変更後の `--src` を指定して `display-eval.ts` を実行し、`../phase5-eval/compare.ts` で比べます。

## 画面での確認（`browser/`）

製品を起動した状態（web: `http://127.0.0.1:5173`）で、repository root から実行します。Chrome（headless）が必要です。

```powershell
node --no-warnings benchmark/coordination-eval/browser/browser-check.ts
node --no-warnings benchmark/coordination-eval/browser/floating-screenshot.ts c1-deriving "Deriving and Combining Time Series of Conditional NF Probabilities (Step 1)"
```

既定の保存先は `<作業用フォルダ>/coordination/browser-check.json`（`--out`）と `<作業用フォルダ>/coordination/shots/`（`--shots`）です。作業用フォルダ、Chrome のプロファイルと実行ファイル、終了時の後始末は、ほかの評価スクリプトと共通です（`../README.md` の「準備」3）。報告に使う記録だけを `browser/` にコピーします。
