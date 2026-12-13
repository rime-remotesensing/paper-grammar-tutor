# 評価パイプライン

現在の製品（Docker）で採用している解析方式の評価です。評価資産は `develop` ブランチにだけ置きます。

置き換えた方式や採用しなかった方式の評価コードと記録は削除しました（Git の履歴に残っています）。各報告書には、比較した不採用の条件や、削除した記録への言及が残っている場合があります。

## 準備

1. 製品を起動します（`.\scripts\start.ps1`）。評価は製品のサービスを使います。

   | Service | port |
   | --- | --- |
   | Stanza | 8010 |
   | PyMuPDF | 8009 |
   | PaddleOCR | 8008 |
   | Ollama（Qwen） | 11434 |
   | 翻訳用 Ollama（PLaMo） | 11436 |
   | Web | 5173 |

2. `web/` で `npm ci` を実行します。評価スクリプトは repository root から host の Node.js で実行し、作業中の画面のソース `web/src` を直接読み込みます（`--src web/src`）。評価スクリプト自体は Node.js の組み込みモジュールだけを使い、読み込んだ製品のコードが使うライブラリは `web/node_modules` から解決されます。評価用の追加のインストールは不要です。`benchmark/package.json` は、評価スクリプトを ES モジュールとして扱わせるためと、型検査・lint のコマンドのためのもので、依存ライブラリはありません。Windows では大文字のドライブ文字のパスから実行してください（`docs/CONTRIBUTING.md`）。
3. 出力（一時ファイル）は作業用フォルダに置きます。既定はこの checkout の `benchmark/results/`（Git 管理外）で、環境変数 `PGT_BENCHMARK_TMP` で別のフォルダにできます。報告に使う記録だけを、各ディレクトリの `results/` または `baselines/` に入れます。OS の一時フォルダ（Windows ではシステムドライブ）には書きません。作業用ファイルを特定のドライブに置く運用では、そのドライブに checkout するか、`PGT_BENCHMARK_TMP` でそのドライブのフォルダを指定します。

   Chrome を使うスクリプト（`phase6-eval/pdf-select.ts`・`canvas-probe.ts`・`tree-math-check.ts`・`superscript-citation-e2e.ts`、`phase7-eval/learning-check.ts`・`fallback-retry-check.ts`、`cpu-mode-eval/ocr-e2e.ts`、`coordination-eval/browser/`）は、保存先と後始末を `safety-eval/browser/session.ts` で共通に扱います。

   | 対象 | 既定 | 変更 |
   | --- | --- | --- |
   | 記録・画面（`--out`、`--shots` を持つスクリプト） | `<作業用フォルダ>/<評価のディレクトリ>/…` | `--out`、`--shots` |
   | Chrome の使い捨てプロファイル | `<作業用フォルダ>/chrome-profiles/<スクリプトの名前>` | `--profile`（空か新しいフォルダ。ほかの内容があるフォルダは使わず、削除もしません） |
   | Chrome の実行ファイル | Windows・macOS の通常のインストール場所、Linux は `google-chrome` | `--chrome`、環境変数 `PGT_CHROME` |

   プロファイルは実行のたびに新しく作り、終了時に Chrome（子プロセスを含む）を止めて削除します。例外や Ctrl+C（SIGINT / SIGTERM / SIGHUP）で終わった場合も同じです。`fallback-retry-check.ts` は、停止した翻訳サービスを同じように必ず起動し直します。強制終了（タスクの kill など）では後始末が動かないため、次の実行の開始時に、前回のプロファイルを作り直します。
4. Git に入れられない入力は `benchmark/local-data/`（Git 管理外）に置きます。

   | 置き場所 | 内容 | 入手先 |
   | --- | --- | --- |
   | `benchmark/local-data/papers/` | PDF 選択・数式の評価に使う論文 PDF：`1312.6114.pdf`、`1412.6980.pdf`、`1502.03167.pdf`、`1512.03385.pdf`、`1609.02907.pdf`（arXiv）、`ocab280.pdf`、`s41586-021-03819-2.pdf`（Nature、上付き引用番号の確認）、`rs70504973.pdf`（Remote Sensing 7(5) 4973、MDPI。数式エディターの数式の確認）、`rs8070535.pdf`（Remote Sensing 8(7) 535、MDPI。`real-pdf-tests` の MDPI の論文） | 各出版元 |
   | `benchmark/local-data/ud/` | `UD_English-EWT_master_en_ewt-ud-test.conllu`、`UD_English-GUM_master_en_gum-ud-test.conllu` | Universal Dependencies の公式 GitHub（UD_English-EWT、UD_English-GUM の master） |
   | `benchmark/local-data/` の下、`benchmark/` と同じ相対パス | 実在する論文の本文を含む評価ケースと記録（下記） | 評価を実施した開発者の手元にのみあります |
   | `benchmark/local-data/real-pdf-tests/` | 論文 PDF に対する PDF レイアウトサービスの回帰テスト（`test_fixtures.py`） | 同上。実行方法は `services/pymupdf_layout/README.md` |

   評価の英文の多くは、上記の論文から取った文です。論文の本文（その解析結果・翻訳を含む記録を含む）は公開できないため、次のファイルは Git に含めず、`benchmark/local-data/` の下に `benchmark/` と同じ相対パスで置いています。報告書がこれらのファイル名を挙げている場合は、その場所を指します。

   - 評価ケース：`safety-eval/cases-phase7.ts`、`safety-eval/cases-phase7-terms.ts`、`safety-eval/cases-regression.json`（スクリプトは `safety-eval/local-cases.ts` で読み込みます）、`phase6-eval/pdf-scenarios.json`、`phase6-eval/math-scenarios.json`、`phase6-eval/superscript-citation-real-scenarios.json`、`phase6-eval/confirm-scenarios.json`、`phase6-eval/analysis-cases.json`、`baselines/phase4-2026-12-08/inputs.json`、`baselines/phase5-2026-12-08/dev-cases.json`
   - 記録：`baselines/phase4-2026-12-08/` の `raw/`、`measure/Bt-cpu.jsonl`、`baselines/phase5-2026-12-08/` の `dev-B1.json` と `final-check/`（`browser-check.json`、`dev-B2.json`、`inner-structure-cases.json`、`stages-*.txt`）、`phase6-eval/results/` の選択・確認・数式の記録と上付き引用番号の生の記録（`superscript-citation-e2e-raw*.json`）、`phase6-eval/probe/`、`phase7-eval/results/` の実行記録（`*.jsonl`）・レビュー（`review-*.md`）・PLaMo と用語の dev／final の記録、`formula-eval/`（数式の選択の記録・切り出し画像・画面、`phase6-eval/rs-formula-*.json` の正解とシナリオ）

   Git に残る評価ケース（`parser-eval/cases-phase4.ts`、`phase5-eval/cases-phase5-heldout.ts` など）と集計結果は、本プロジェクトが作成した英文と数値だけを含みます。

## 型検査と lint

評価スクリプト（TypeScript）は、画面とは別に `benchmark/` で検査します。`web/` の TypeScript と Oxlint（`web/.oxlintrc.json` の設定）を使うため、先に `web/` で `npm ci` を実行しておきます。

```powershell
cd benchmark
npm run typecheck
npm run lint
```

## 評価の一覧

| 対象 | 場所 | 主なスクリプト | 採用時の記録・報告 |
| --- | --- | --- | --- |
| 構文解析（Stanza electra-large）、CSR、基本の骨格、Structure Tree | `parser-eval/`、`phase5-eval/` | `build-inputs.ts`、`run-parse.ts`、`display-eval.ts`、`score-heldout.ts`、`compare.ts`、`attachment-check.ts`、`ud-score.ts` | `baselines/phase4-2026-12-08/`、`baselines/phase5-2026-12-08/`、`parser-eval/PHASE4-REPORT.md`、`phase5-eval/PHASE5-REPORT.md` |
| PDF の数式：選択から LaTeX 表示まで（数式エディターの数式、本文フォントの添字を持つ文中の数式、選択の方法） | `formula-eval/` | `capture.ts`、`replay.py`、`score.ts`、`page-scan.py` | `formula-eval/results/`、`formula-eval/REPORT.md` |
| 並列述語と共有要素（共通目的語・共通補語、述語の後ろの修飾語） | `coordination-eval/` | `score.ts`（`phase5-eval/display-eval.ts` の出力を採点） | `coordination-eval/results/`、`coordination-eval/REPORT.md` |
| PDF 選択、数式認識（PP-FormulaNet_plus-M）・LaTeX 表示 | `phase6-eval/` | `pdf-select.ts`、`tree-math-check.ts`、`py/` | `phase6-eval/results/`、`phase6-eval/REPORT.md` |
| 語彙・表現・語法、Qwen による読解支援 | `phase7-eval/`、`safety-eval/` | `learning-run.ts`、`score-phase7.ts`、`learning-check.ts` | `phase7-eval/results/`、`phase7-eval/REPORT.md` |
| PLaMo による全文訳・専門用語訳 | `phase7-eval/` | `term-run.ts`（条件 A / T）、`plamo-run.ts` | `phase7-eval/results/plamo/`、`phase7-eval/PLAMO-REPORT.md` |
| 処理時間・リソース使用量 | 各ディレクトリ | `learning-run.ts`（呼び出しごとの時間）、`parser-eval/burst.ts`、`safety-eval/sample-resources.ts` | 各報告書 |
| 翻訳のフォールバックとキャッシュ | `phase7-eval/` | `fallback-retry-check.ts` | `phase7-eval/results/fallback-retry-check.json` |
| CPU モードと GPU モードの比較 | `cpu-mode-eval/` | `compare-learning.ts`、`ocr-e2e.ts`、`py/ocr_parity.py`、`py/recovery_probe.py`（上の評価スクリプトも CPU モードで使用） | `cpu-mode-eval/README.md`、`cpu-mode-eval/results/` |

## 再実行の例（repository root から）

### 構文解析・CSR・Structure Tree

```powershell
$R = "benchmark/results/syntax"; $B5 = "benchmark/baselines/phase5-2026-12-08"
node --no-warnings benchmark/parser-eval/build-inputs.ts --src web/src --out $R/inputs.json
node --no-warnings benchmark/parser-eval/run-parse.ts --base http://127.0.0.1:8010 --inputs $R/inputs.json --out $R/raw-Bt.jsonl --label Bt
$env:VITE_PGT_STANZA_MODEL = "accurate-dep"
node --no-warnings benchmark/phase5-eval/display-eval.ts --src web/src --parser Bt --raw $R/raw-Bt.jsonl --cases benchmark/local-data/baselines/phase5-2026-12-08/dev-cases.json --out $R/dev.json
node --no-warnings benchmark/phase5-eval/compare.ts --a benchmark/local-data/baselines/phase5-2026-12-08/final-check/dev-B2.json --b $R/dev.json --out $R/diff-dev.json
node --no-warnings benchmark/phase5-eval/display-eval.ts --src web/src --parser Bt --raw $R/heldout-raw.jsonl --live http://127.0.0.1:8010 --live-out $R/heldout-raw.jsonl --cases $B5/heldout-cases.json --out $R/heldout.json
node --no-warnings benchmark/phase5-eval/score-heldout.ts --runs B2=$B5/final-check/heldout-B2.json,now=$R/heldout.json --out $R/heldout-score.json
node --no-warnings benchmark/parser-eval/ud-score.ts --base http://127.0.0.1:8010 --conllu benchmark/local-data/ud/UD_English-GUM_master_en_gum-ud-test.conllu --label now --out $R/ud-gum.json --tokenize
node --no-warnings benchmark/parser-eval/burst.ts --base http://127.0.0.1:8010 --inputs $R/inputs.json --n 50 --out $R/burst.json
```

`compare.ts` は採用時の記録との差分（基本の骨格、Tree、語彙カードの役割など）を、`score-heldout.ts` は hold-out の仮の正解（`phase5-eval/cases-phase5-heldout.ts`）に対する得点を出します。`ud-score.ts` は製品の service に合わせ、`--tokenize`（tokenizer を含む評価）で実行します。

### PDF 選択・数式

```powershell
node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5173 --papers benchmark/local-data/papers --scenarios benchmark/local-data/phase6-eval/pdf-scenarios.json --out benchmark/results/pdf-select.json [--floating]
node --no-warnings benchmark/phase6-eval/pdf-select.ts --url http://127.0.0.1:5173 --papers benchmark/local-data/papers --scenarios benchmark/local-data/phase6-eval/math-scenarios.json --out benchmark/results/math.json
node --no-warnings benchmark/phase6-eval/tree-math-check.ts --url http://127.0.0.1:5173 --out benchmark/results/tree-math.json
```

### 語彙・表現・読解支援・PLaMo

```powershell
$env:VITE_PGT_STANZA_MODEL = "accurate-dep"; $env:PGT_TRANSLATION_URL = "http://127.0.0.1:11436"
node --no-warnings benchmark/safety-eval/learning-run.ts --src web/src --set phase7-dev --out benchmark/results/learning-dev.jsonl
node --no-warnings benchmark/safety-eval/score-phase7.ts --runs ref=benchmark/local-data/phase7-eval/results/plamo-phase7-dev.jsonl,now=benchmark/results/learning-dev.jsonl --out benchmark/results/score.json --review benchmark/results/review.md
node --no-warnings benchmark/phase7-eval/term-run.ts --src web/src --split dev --conditions A,T --out benchmark/results/terms
node --no-warnings benchmark/phase7-eval/learning-check.ts --url http://127.0.0.1:5173 --out benchmark/results/learning-check.json
node --no-warnings benchmark/phase7-eval/fallback-retry-check.ts --url http://127.0.0.1:5173 --compose-dir . --out benchmark/results/fallback.json
```

`PGT_TRANSLATION_URL` を外すと Qwen だけで実行します。`learning-run.ts` の `--set` は `phase7-dev`、`phase7-final`、`quality`（以前の Phase の回帰用の文）などです（`safety-eval/learning-run-cases.ts`）。

### リソース使用量

```powershell
node --no-warnings benchmark/safety-eval/sample-resources.ts --out benchmark/results/resources.csv --stop benchmark/results/stop --interval 3
```

`benchmark/results/stop` ファイルを作ると記録を止めます。GPU の値は GPU 全体の合計です。

## PLaMo の生成物

`phase7-eval/results/` の一部には PLaMo 3 Translate の生成物が含まれます（Built with PLaMo）。これらで学習したモデルには PLaMo Community License の条件が適用されます。該当ファイルは `phase7-eval/results/PLAMO-OUTPUT-NOTICE.md` を参照してください。
