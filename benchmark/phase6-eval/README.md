# Phase 6 評価（PDF選択・数式認識）

結果と結論は `REPORT.md` に、既知の制約は `KNOWN-LIMITATIONS.md` にあります。段組み判定と上付き引用番号の修正（2026-12-12）の検証記録は `SUPERSCRIPT-CITATIONS-REPORT.md` にあります。

| ファイル | 内容 |
| --- | --- |
| `pdf-select.ts` | Chrome を CDP で操作して PDF 上で実際にドラッグし、入力欄の文章を期待値と比較します。主なオプションは `--floating`（Floating Analysis）、`--only <id,...>`、`--trace` |
| `pdf-scenarios.json` | 選択シナリオ 9 件（同一段、左段→右段、ページ跨ぎ、逆方向、スクロール、複数ページ×複数段、数式を含む段落） |
| `math-scenarios.json` | 数式シナリオ 4 件。期待値は空で、出力は目視で評価します |
| `py/crops.py`, `py/formula_bench.py` | 数式認識の計測: 論文から数式領域を切り出し（PyMuPDF service の image で実行）、モデルごとの認識結果と時間・GPU メモリを記録（PaddleOCR service の image で実行）。採用は `PP-FormulaNet_plus-M` |
| `results/` | 本報告の測定結果。trace と絶対パスは除いています。`formula-model-*` は採用を決めたときの S/M/L の比較です |
| `tree-math-check.ts`, `canvas-probe.ts` | Structure Tree の数式表示の確認、PDF の canvas 上の位置の確認 |
| `demo-pdf-scenarios.json` | デモ論文（`docs/demo/demo-paper.pdf`）の選択シナリオ 9 件（段組み判定の確認） |
| `superscript-citation-e2e.ts` | 上付き引用番号の確認。入力欄の文字列、Stanza・Qwen・PLaMo への要求本文、Structure Tree、ハイライトを記録・判定します（通常表示と Floating Analysis） |
| `superscript-citation-scenarios.json`, `py/superscript_links_pdf.py` | 上付き引用番号のシナリオ 8 件と、その合成 PDF（内部リンク付き）を作るスクリプト |

## 再現手順

```sh
# 製品環境（http://127.0.0.1:5173）に対して実行する
node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5173 --papers benchmark/local-data/papers \
  --scenarios benchmark/local-data/phase6-eval/pdf-scenarios.json --out <out.json> [--floating]
node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5173 --papers benchmark/local-data/papers \
  --scenarios benchmark/local-data/phase6-eval/math-scenarios.json --out <out.json>
```

論文 PDF（arXiv 1502.03167、1512.03385、1412.6980、1312.6114、1609.02907 と ocab280）はリポジトリに含めず、`benchmark/local-data/papers/` に置きます（`../README.md`）。
