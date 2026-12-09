# Phase 6 評価（PDF選択・数式認識）

結果と結論は `REPORT.md` に、既知の制約は `KNOWN-LIMITATIONS.md` にあります。

| ファイル | 内容 |
| --- | --- |
| `pdf-select.ts` | Chrome を CDP で操作して PDF 上で実際にドラッグし、入力欄の文章を期待値と比較します。主なオプションは `--floating`（Floating Analysis）、`--only <id,...>`、`--trace` |
| `pdf-scenarios.json` | 選択シナリオ 9 件（同一段、左段→右段、ページ跨ぎ、逆方向、スクロール、複数ページ×複数段、数式を含む段落） |
| `math-scenarios.json` | 数式シナリオ 4 件。期待値は空で、出力は目視で評価します |
| `vite.measure.config.mjs` | 測定用の開発サーバー。phase6 の worktree を、任意の layout / stanza service に接続します |
| `py/crops.py`, `py/formula_bench.py`, `py/cmp.mjs` | 数式モデル比較: 切り出し、モデルごとの認識と時間・GPUメモリ、出力比較 |
| `results/` | 本報告の測定結果。trace と絶対パスは除いています |

## 再現手順

```sh
# 製品環境（http://127.0.0.1:5173）に対して実行する
node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5173 --papers <論文PDFのフォルダ> \
  --scenarios benchmark/phase6-eval/pdf-scenarios.json --out <out.json> [--floating]
node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5173 --papers <論文PDFのフォルダ> \
  --scenarios benchmark/phase6-eval/math-scenarios.json --out <out.json>
```

論文 PDF（arXiv 1502.03167、1512.03385、1412.6980、1312.6114、1609.02907）はリポジトリに含めません。
