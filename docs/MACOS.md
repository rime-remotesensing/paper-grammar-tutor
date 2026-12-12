# Apple Silicon版のセットアップと検証

開発用の起動経路です。macOSでのGPU配置と通し動作の確認が完了してから対応版として扱います。

| 処理 | 実行環境 |
|---|---|
| Web、PyMuPDF、Stanza、PLaMo | Docker DesktopのLinux ARM64コンテナ、CPU |
| Qwen | macOSネイティブOllama、Metal |
| PP-OCRv6 mediumとPP-FormulaNet_plus-M | macOSネイティブFastAPI、ONNX RuntimeのCore ML |

## 起動

Apple Silicon版Docker DesktopとmacOS版Ollamaをインストールし、Docker Desktopを起動してください。開発用の配布では、後述の検証済み数式モデルフォルダーを `PGT_MACOS_FORMULA_ARTIFACT` に指定できます。初回起動は専用のPython環境、公式文字OCRモデル、Qwenのモデルを準備します。

```sh
export PGT_MACOS_FORMULA_ARTIFACT="/path/to/verified-formula"
bash scripts/macos.sh start
bash scripts/macos.sh status
bash scripts/macos.sh diagnose --formula-image /path/to/formula-crop.png
bash scripts/macos.sh update
bash scripts/macos.sh stop
```

`start` と `update` は `--no-browser` を受け付けます。PLaMoの取得は、`licenses/plamo/` の条件を確認し、同意する場合に `--accept-plamo-license` を指定してください。未取得時と利用不能時にはアプリでQwenの翻訳経路が使われます。

- Webは `localhost:5173`、OCRは `127.0.0.1:8008`、Qwenは `localhost:11434` を使用します。PyMuPDFからOCRへの接続先は `host.docker.internal:8008` です。起動処理がDocker側からヘルスを確認します。
- 専用ランタイム、モデル、ログは `~/Library/Application Support/Paper Grammar Tutor/` に置きます。Dockerプロジェクト名は `paper-grammar-tutor-macos` です。停止時はモデルとボリュームを保持し、ランチャー管理外のOllamaは終了しません。
- `diagnose` はOCRのモデルごとのGPU診断、数式の遅延ロード結果、Ollamaの稼働中モデルを出力します。数式ファイルを渡すと、実際の `/formula` 要求でロードとAPI動作を確認できます。QwenのGPU状況は、アプリで解析後にOllamaの `size_vram` とモデル状態を確認してください。
- 数式用ONNXが未配置の場合、文字OCRは起動し、数式APIは利用不可を返します。数式ONNXを入れ替える場合は `update` を使います。最終配布にはモデルの同梱または検証済み取得元の用意と、配布する実行ファイルの署名・公証が必要です。

## 数式ONNXの開発側ビルド

公式の [PP-FormulaNet_plus-M](https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-M/tree/712e6e2e4c313b1ea163be5c350127b82662c58d) の `inference.json`、`inference.pdiparams`、`inference.yml` を同じフォルダーに取得します。変換はLinux AMD64上のPython 3.12、PaddlePaddle 3.3.1、Paddle2ONNX 2.1.0、ONNX 1.17.0で検証しました。Debian slimでは `libgomp1` とPythonの `packaging` が必要でした。出力は要求したopset 17から、変換ツールによりopset 18になりました。

```sh
python services/paddle_ocr/export_formula.py paddle-formula formula-full
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-full crops/*.png --write-manifest

python services/paddle_ocr/split_formula.py formula-full formula-split
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-split crops/*.png --write-manifest
```

分割版は一括ONNXの元のループ境界を使い、重みをコピーして画像エンコーダーと1ステップ分のデコーダーに分けます。元の初期状態、終了条件、生成上限を引き継ぎます。分割ツールは検証した一括ONNXのSHA-256を要求します。変換ツールが別のバイト列を生成した場合は、元のPaddle版との比較をやり直してから対応するハッシュを更新してください。

`verify_apple.py` の比較用環境には、現行PaddleOCR・PaddleXの依存に加え、PaddlePaddle 3.3.1とONNX Runtime 1.32.0が必要です。スクリプトはPaddleの元グラフと重み、前後処理設定を照合し、指定した全画像のトークン列とLaTeXが一致した場合にmanifestを出力します。配布単位は、生成したONNX、設定、manifestと、分割版では `interface.json` です。ライセンスと出典、変換ツールの版、元のSHA-256を添付してください。重みと論文PDFはGitに置きません。

## Apple GPUでの合否判定

OCRサービスはモデルごとに試験入力を実行し、ORTプロファイルのCore MLノード実行と、Core ML Compute Planの主要演算のGPU配置を照合します。主要演算のCPU実行を検出した場合はヘルスにエラーを出します。分割版の数式はエンコーダーとデコーダーを個別に判定できます。これは試験入力での診断なので、Mac実機では既存PDFのページ・行・欠字回復と、複数の数式を実行し、InstrumentsでGPU利用を裏付けます。

```sh
python services/paddle_ocr/verify_apple.py ocr paddle-ocr-models ocr-onnx-models fixtures/*.png --coreml
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-split crops/*.png --coreml
```

評価側のPythonは開発者向けです。CPU比較で結果が一致していても、Metal、Core ML、本番のレイテンシー、メモリ、Docker Desktopからホストへの接続は実機確認が必要です。分割版で主要演算がCore MLに配置できない場合に、同じ重みを使うMPS移植を評価します。
