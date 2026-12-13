# PDF の数式：選択から LaTeX 表示までの評価

PDF 上の選択から、数式の領域の検出・切り出し・認識（PP-FormulaNet_plus-M）・英文への挿入までを通しで評価します。数式認識モデル単体の評価は `../phase6-eval/`（`py/formula_bench.py`）にあります。結果と判断は `REPORT.md`、既知の制約は `KNOWN-LIMITATIONS.md` です。

| file | 内容 |
| --- | --- |
| `capture.ts` | 実際の画面（製品の web）で PDF を開き、シナリオの選択をドラッグして、各段階を記録します：ブラウザの選択テキスト、`/layout/selection` の要求と応答（数式の領域）、`/layout/formula` の要求と応答（LaTeX）、入力欄、プレビュー、画面。`--floating` で Floating Analysis、`--analyse` で基本の骨格・Structure Tree・行を選んだときのハイライトと読み方も記録します |
| `replay.py` | 記録した選択の要求を、PyMuPDF サービスのあるバージョンのコードに直接与えます（ブラウザなし）。web は変わらないので要求は同じで、変更前と変更後のコードを同じ入力で比べられます。`--recognise` で数式認識（PaddleOCR サービス）まで行います |
| `page-scan.py`、`compare-scan.ts` | 過剰検出・回帰の確認：各 PDF の全ページを、そのページ全体を選んだ場合として数式の領域を求め、変更前後で増えた・消えた・範囲が変わった領域を一覧にします |
| `textlayer-probe.ts` | 実際の画面での PDF.js のテキストレイヤー（スパンの文字と位置）。数式エディターの数式は順不同の断片として並ぶため、シナリオの始点・終点（出現番号つき）はここから取ります |
| `score.ts` | `replay.py` の記録を正解と照合します（下記） |
| `results/summary.json` | 2026-12-13 の変更の評価の集計（件数と合否だけ） |

選択のシナリオ、正解、記録（論文の本文・数式・画像を含む）は Git に入れず、`benchmark/local-data/` に置きます（`../README.md`）：

| 置き場所 | 内容 |
| --- | --- |
| `local-data/phase6-eval/rs-formula-gold.json` | 正解：数式 (1)〜(3) の LaTeX と範囲、文中の数式 8 件。評価の前に固定し、結果に合わせて変えません |
| `local-data/phase6-eval/rs-formula-selection-scenarios.json` | 選択の 26 シナリオ（数式だけ・一部分・前の英文と・後の英文と・前後と・逆方向・複数の数式・ページをまたぐ・報告された 3 件） |
| `local-data/phase6-eval/rs-formula-scenarios.json` | 報告された 3 件の選択 |
| `local-data/formula-eval/` | 記録（`records/`）、切り出した画像（`crops/`、条件 B・C と解像度・余白の比較）、画面（`shots/`）、テキストレイヤーとシナリオの生成（`textlayer/`） |

## 採点（`score.ts`）

シナリオが選ぶ各数式について：

| 項目 | 合格の条件 |
| --- | --- |
| detected | 数式に重なる独立数式の領域がある |
| extracted | 一つの独立数式の領域が数式全体を含み（1.5 pt の許容）、数式から 20 pt を超えてはみ出さない（隣の行・番号・段組みを含まない） |
| grouped | 中心が数式の中にある領域がちょうど一つ（分割されていない） |
| latex | 表記の違い（空白、`\mathit`・`\text`、`\mid` と `\|`、`\left`・`\right`、中括弧、`aligned`）だけを正規化して正解と一致する。項・添字・演算子・行・分子・分母の欠落や文字の違いは不合格 |
| renders | KaTeX で表示できる |
| proseClean | 数式のプレースホルダーと前後の英文の間に、句読点と式番号のほかに何もない（数式の断片が英文に残っていない） |

文中の数式は、添字を持つものは領域の LaTeX が正解と一致すること、添字のないものは英文にそのまま残ること（または LaTeX が一致すること）を数えます。レンダリングできることだけでは合格にしません。

## 実行（repository root から）

製品を起動した状態で実行します。ブラウザの確認の保存先と後始末は `../safety-eval/browser/session.ts` です（`../README.md` の「準備」3）。

```powershell
$L = "benchmark/local-data"
# 1. 実際の画面で記録（変更前の製品で行えば条件 A）
node --no-warnings benchmark/formula-eval/capture.ts --papers $L/papers --scenarios $L/phase6-eval/rs-formula-selection-scenarios.json --out benchmark/results/formula-eval/capture.json
# 2. 同じ要求を変更前・変更後のコードで再生（製品の pymupdf-layout イメージ、コードを /src にマウント）
docker run --rm -e PGT_PADDLE_OCR_URL=http://host.docker.internal:8008 -v "${PWD}/services/pymupdf_layout:/src:ro" -v "${PWD}/$L/papers:/papers:ro" -v "${PWD}/benchmark:/bench" --entrypoint python paper-grammar-tutor-pymupdf-layout /bench/formula-eval/replay.py /bench/results/formula-eval/capture.json --recognise --json /bench/results/formula-eval/after.json
# 3. 採点
node --no-warnings benchmark/formula-eval/score.ts --gold $L/phase6-eval/rs-formula-gold.json --scenarios $L/phase6-eval/rs-formula-selection-scenarios.json --runs before=<before.json>,after=benchmark/results/formula-eval/after.json
# 4. 全ページの過剰検出・回帰
docker run --rm -v "${PWD}/services/pymupdf_layout:/src:ro" -v "${PWD}/$L/papers:/papers:ro" -v "${PWD}/benchmark:/bench" --entrypoint python paper-grammar-tutor-pymupdf-layout /bench/formula-eval/page-scan.py /bench/results/formula-eval/scan-after.jsonl
node --no-warnings benchmark/formula-eval/compare-scan.ts --before <scan-before.jsonl> --after benchmark/results/formula-eval/scan-after.jsonl --list
```

変更前のコードは `git archive <commit> services/pymupdf_layout | tar -x -C benchmark/results/formula-eval/before-src` で取り出し、`/src` にマウントします。サービスの単体テストは `docs/CONTRIBUTING.md` の「テスト」の手順です。
