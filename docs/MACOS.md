# Apple Silicon版のセットアップと検証

Windows・Linux版と同じCPU・GPUの役割分担を目標とした、Apple Silicon向けの開発版です。macOS実機での動作、GPU配置、処理速度、認識精度は未検証で、動作保証はありません。

| 処理 | 実行環境 |
|---|---|
| Web、PyMuPDF、Stanza、PLaMo | Docker DesktopのLinux ARM64コンテナ、CPU |
| Qwen | macOSネイティブOllama、Metal |
| PP-OCRv6 mediumとPP-FormulaNet_plus-M | macOSネイティブFastAPI、ONNX RuntimeのCore ML |

## 起動

Core MLのGPU診断に macOS 14.4 以降の Apple Silicon が必要です。Apple Silicon版Docker DesktopとmacOS版Ollamaをインストールし、Docker Desktopを起動してください。初回起動は専用のPython環境、OCRモデル、Qwenのモデルを準備し、Dockerイメージのビルド時にStanzaのモデルを取得します。[Core ML Compute Plan の対応条件](https://github.com/microsoft/onnxruntime/blob/main/onnxruntime/core/providers/coreml/model/model.mm)

```sh
git clone https://github.com/rime-remotesensing/paper-grammar-tutor.git
cd paper-grammar-tutor
bash scripts/macos.sh start
bash scripts/macos.sh status
bash scripts/macos.sh diagnose --formula-image /path/to/formula-crop.png
bash scripts/macos.sh rebuild
bash scripts/macos.sh stop
bash scripts/macos.sh models
```

`start` と `rebuild`（別名 `update`）は `--no-browser` を受け付けます。PLaMoの取得は、`licenses/plamo/` の条件を確認し、同意する場合に `start --accept-plamo-license` を指定してください。未取得時と利用不能時にはアプリでQwenの翻訳経路が使われます。

- Webは `localhost:5173`、OCRは `127.0.0.1:8008`、Qwenは `localhost:11434` を使用します。PyMuPDFからOCRへの接続先は `host.docker.internal:8008` です。起動処理がDocker側からヘルスを確認します。
- 専用ランタイム、モデル、ログは `~/Library/Application Support/Paper Grammar Tutor/` に置きます。Dockerプロジェクト名は `paper-grammar-tutor-macos` です。停止時はモデルとボリュームを保持し、ランチャー管理外のOllamaは終了しません。
- 起動時と診断時にネイティブOllamaの版を取得し、Windows・LinuxのQwenで評価済みの `0.32.9` と異なる場合に通知します。異なる版でも起動を続けます。
- `diagnose` はQwenのロード状態と `size_vram`、OCR・数式のCore ML配置診断を別々に表示します。Qwenはアプリで解析した直後に確認してください。数式画像を渡すと `/formula` で遅延ロードと推論を実行します。
- `models` は停止中に実行でき、文字OCRと数式ONNXを取得します。数式モデルは公開後、初回の `start` または `rebuild` でも自動取得されます。公開前は文字OCRを起動でき、数式APIは利用不可を返します。起動中の環境へ数式モデルを追加する場合は `rebuild` を実行します。

## 数式ONNXの配布

配布先はこのリポジトリの GitHub Releases とし、タグを `formula-onnx-pp-formulanet-plus-m-v1` に固定します。エンコーダーが 276,923,667 B、デコーダーが 418,012,724 B です。設定と検証情報を含むモデル一式は 697,181,495 B（約 665 MiB）です。各ファイルは GitHub Releases の 2 GiB 上限内です。Hugging Face のコミット固定リポジトリも配布候補です。[GitHub Releases の仕様](https://docs.github.com/en/repositories/releasing-projects-on-github/about-releases)

固定した上流リビジョンは Apache License 2.0 です。第4条に従い、ライセンス本文、変換・分割を明記した変更通知、適用される上流の権利・帰属表示を成果物と一緒に配布します。固定リビジョンに独立した上流 NOTICE ファイルはありません。上流名とリビジョンをリリース本文および `NOTICE.txt` に記載し、変換済みの `encoder.onnx` と `decoder.onnx` を変更ファイルとして明示します。[上流モデルとファイル一覧](https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-M/tree/712e6e2e4c313b1ea163be5c350127b82662c58d) · [Apache License 2.0 第4条](https://www.apache.org/licenses/LICENSE-2.0#redistribution)

承認後、検証したコミットを指す上記タグのリリースに `encoder.onnx`、`decoder.onnx`、`interface.json`、`inference.yml`、`manifest.json`、`LICENSE.txt`、`NOTICE.txt` を添付します。`LICENSE.txt` は [Apacheの公式テキスト](https://www.apache.org/licenses/LICENSE-2.0.txt)、`NOTICE.txt` は [変換の変更通知](../licenses/pp-formulanet-plus-m-NOTICE.txt) を使用します。モデル取得側はコード内のタグと SHA-256 を使用し、ライセンスと変更通知を含む全ファイルを検証してからキャッシュを切り替えます。ファイルを更新する際は新しいタグとハッシュをコミットし、新版を別のリリースとして公開します。公開前の開発者検証では `PGT_MACOS_FORMULA_ARTIFACT` で検証済みディレクトリを指定できます。

## 数式ONNXの開発側ビルド

変換と比較評価のスクリプトは `develop` にあります。

公式の [PP-FormulaNet_plus-M](https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-M/tree/712e6e2e4c313b1ea163be5c350127b82662c58d) の `inference.json`、`inference.pdiparams`、`inference.yml` を同じフォルダーに取得します。変換はLinux AMD64上のPython 3.12、PaddlePaddle 3.3.1、Paddle2ONNX 2.1.0、ONNX 1.17.0で検証しました。Debian slimでは `libgomp1` とPythonの `packaging` が必要でした。出力は要求したopset 17から、変換ツールによりopset 18になりました。

変換前に `export_formula.py` が上流3ファイルのSHA-256と変換ツールの版を確認します。変換後は `split_formula.py` が一括ONNXのSHA-256を確認します。Linux AMD64のクリーン環境で再変換し、一括版・エンコーダー・デコーダーのSHA-256がDドライブの検証済み成果物と一致することを確認しました。配布用の `interface.json` は改行をLFに統一しました。比較画像数を替えると、その枚数を含む `manifest.json` のハッシュも変わります。

```sh
python services/paddle_ocr/export_formula.py paddle-formula formula-full
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-full crops/*.png --write-manifest

python services/paddle_ocr/split_formula.py formula-full formula-split
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-split crops/*.png --write-manifest
```

分割版は一括ONNXの元のループ境界を使い、重みをコピーして画像エンコーダーと1ステップ分のデコーダーに分けます。元の初期状態、終了条件、生成上限を引き継ぎます。分割ツールは検証した一括ONNXのSHA-256を要求します。変換ツールが別のバイト列を生成した場合は、元のPaddle版との比較をやり直してから対応するハッシュを更新してください。

`verify_apple.py` の比較用環境には、現行PaddleOCR・PaddleXの依存に加え、PaddlePaddle 3.3.1とONNX Runtime 1.32.0が必要です。スクリプトはPaddleの元グラフと重み、前後処理設定を照合し、指定した全画像のトークン列とLaTeXが一致した場合にmanifestを出力します。配布単位は、生成したONNX、設定、manifestと、分割版では `interface.json` です。ライセンスと出典、変換ツールの版、元のSHA-256を添付してください。重みと論文PDFはGitに置きません。

## CUDA製品版との比較

Windowsで稼働中の製品OCR APIを基準に、既存のPDF由来ページ5枚と行画像1枚をONNX Runtime 1.32.0で比較しました。ページの行数・文字列と、行APIの文字列・検出数は全6枚で一致しました。単語ボックスは4枚で完全一致し、2枚で計103個のボックスに最大4 pxの座標差がありました。ページの行信頼度の差は最大0.005552で、行画像の信頼度は一致しました。単語信頼度には比較可能な数値ペアがありませんでした。

数式は、稼働中の製品と同じCUDAイメージ、重み、推論設定からトークンを採取し、ONNX Runtime 1.32.0の分割版と比較しました。既存の数式画像3枚と表示数式49枚の全52枚で、トークン列とLaTeXが完全一致しました。

```sh
python services/paddle_ocr/verify_apple.py ocr paddle-ocr-models ocr-onnx-models fixtures/*.png --ocr-baseline-url http://127.0.0.1:8008
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-split crops/*.png --cuda-baseline
```

2つ目のコマンドにはPaddle CUDAとONNX Runtime 1.32.0を実行できる評価環境を使います。製品CUDAイメージのPythonで同版のONNX Runtimeが入手できない場合は、CUDA側で `formula_baseline` と `formula_output`、ONNX側で `create_formula` と `formula_output` を使って同じ画像の出力を採取し、照合します。

## Linux ARM64での確認

Windows上のDocker DesktopでLinux ARM64をエミュレートし、Stanzaの `accurate-dep` と `default` をそれぞれオフラインで起動して2文ずつ解析しました。`accurate-dep` の応答は稼働中のWindows製品環境と両文で一致しました。PLaMoは同意済みのモデルを読み取り専用で利用し、製品と同じ翻訳プロンプトと推論設定で英文から日本語訳を生成しました。

WebとPyMuPDFもARM64イメージをビルドし、WebのHTTP応答とPyMuPDFによるPDF処理を確認しました。ARM64コンテナから `host.docker.internal:8008` 経由でホスト側のOCRヘルスを取得しました。macOSネイティブのOCRとの接続はMac実機で確認します。

## Apple GPUでの合否判定

OCRサービスはモデルごとに試験入力を実行し、ORTプロファイルのCore MLノード実行と、Core ML Compute Planの主要演算のGPU配置を照合します。主要演算のCPU実行を検出した場合はヘルスにエラーを出します。分割版の数式はエンコーダーとデコーダーを個別に判定できます。これは試験入力での診断なので、Mac実機では既存PDFのページ・行・欠字回復と、複数の数式を実行し、InstrumentsでGPU利用を裏付けます。

```sh
python services/paddle_ocr/verify_apple.py ocr paddle-ocr-models ocr-onnx-models fixtures/*.png --coreml
python services/paddle_ocr/verify_apple.py formula paddle-formula formula-split crops/*.png --coreml
```

評価側のPythonは開発者向けです。CPU比較で結果が一致していても、Metal、Core ML、本番のレイテンシー、メモリ、Docker Desktopからホストへの接続は実機確認が必要です。分割版で主要演算がCore MLに配置できない場合に、同じ重みを使うMPS移植を評価します。

実機では `status` でコンテナとネイティブサービスを確認し、既存評価PDFの解析をWebから実行します。PyMuPDF経由でOCRが呼ばれ、文字列・単語ボックス・信頼度と数式のLaTeXを上のCUDA比較と同じ評価画像で照合できることを確認します。解析直後の `diagnose --formula-image ...` でQwenの `size_vram`、文字検出・文字認識、数式エンコーダー・デコーダーの診断を記録し、Instrumentsで各リクエストのGPU演算を確認します。
