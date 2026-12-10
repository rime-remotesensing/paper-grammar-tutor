# インストールと起動

Paper Grammar Tutor は Docker で動作します。画面、PDF レイアウト解析、OCR・数式認識、構文解析、LLM の各サービスを Docker Compose で起動します。Node.js、Python、CUDA、Ollama を個別にインストールする必要はありません。Docker を使わずに実行する手順は提供していません。

## 動作環境

検証済みの環境は次のとおりです。

- Windows 10 / 11
- Docker Desktop（WSL2 backend）
- NVIDIA GPU（検証機：RTX 4070 Ti SUPER 16 GB、RTX 5070 12 GB）
- Docker から GPU を使える NVIDIA ドライバ
- Git、または GitHub からの ZIP ダウンロード

macOS、AMD・Intel の GPU、ARM、GPU のない環境は検証していません。OCR と数式認識には NVIDIA GPU が必要です。

## 起動

Docker Desktop を起動し、リポジトリのフォルダで PowerShell を開いて実行します。

```powershell
.\scripts\start.ps1
```

起動スクリプトは、Docker と Docker Compose が使えることを確認してから 6 つのサービスを起動し、すべてが動作するまで待ちます。PaddleOCR が GPU を使えること、Stanza が設定どおりのモデルを読み込んだことも確認します。PaddleOCR のモデルと `qwen2.5:7b-instruct` が未取得の場合だけダウンロードし、最後に <http://localhost:5173> をブラウザで開きます。

初回は大きな Docker イメージとモデルを取得するため、ネットワーク環境によっては数分以上かかります。モデルは Docker ボリュームに保存され、通常の再起動では再ダウンロードされません。

### 翻訳モデル PLaMo 3 Translate（任意）

参考訳と専門用語の訳に、翻訳モデル PLaMo 3 Translate（Built with PLaMo）を使えます。PLaMo には本ソフトウェアとは別の PLaMo Community License が適用されます。[利用条件](../licenses/plamo/README.md)を確認し、同意する場合のみ、次のどちらかで起動します。

```powershell
.\scripts\start.ps1 -AcceptPlamoLicense
```

または、`.env` に `PGT_PLAMO_LICENSE=accept` を書いてから `.\scripts\start.ps1` を実行します。モデル（約 1.8 GB）は公式配布元から取得されます。同意しない場合は取得されず、参考訳と専門用語の訳は Qwen が作成します。

### 起動と再ビルド

通常の起動と再ビルドは分かれています。

| 操作 | コマンド | 内容 |
| --- | --- | --- |
| 通常の起動 | `.\scripts\start.ps1` | 既存のイメージで起動します。まだないイメージだけをビルドします（初回）。 |
| 再ビルド | `.\scripts\start.ps1 -Rebuild` | ソースを更新した後、すべてのイメージを再ビルドして起動します。 |
| 一部の再ビルド | `.\scripts\start.ps1 -Rebuild -Service web,stanza-syntax` | 指定したサービスだけを再ビルドします。 |

再ビルドでは、変更のない Docker のレイヤーを再利用します。Stanza のイメージは、PyTorch（CPU 版）、パッケージ、モデル、サービスのコードの順にレイヤーを分けているため、コードだけを変更した場合はパッケージと Stanza のモデルを再ダウンロードしません。PaddleOCR と Ollama のモデルは Docker ボリュームにあり、再ビルドの影響を受けません。

### 停止と状態確認

```powershell
.\scripts\stop.ps1
.\scripts\status.ps1
```

停止スクリプトは `docker compose down` を実行します。`-v` は付けないため、モデルを保存したボリュームは残ります。状態確認スクリプトは、各サービスの状態と、取得済みのモデルを表示します。

## サービスとポート

| サービス | URL・ポート | 実行 |
| --- | --- | --- |
| Web | <http://localhost:5173> | nginx |
| PaddleOCR（OCR・数式認識） | `http://127.0.0.1:8008` | GPU |
| PyMuPDF layout | `http://127.0.0.1:8009` | CPU |
| Stanza syntax | `http://127.0.0.1:8010` | CPU |
| Ollama（Qwen） | `http://localhost:11434` | GPU |
| 翻訳用 Ollama（PLaMo 3 Translate） | `http://localhost:11436` | CPU（8 スレッド） |

どのサービスも `127.0.0.1` だけで公開され、他のコンピューターからは接続できません。

使用しているイメージとバージョンは次のとおりです。

| 役割 | イメージ・バージョン |
| --- | --- |
| 画面のビルド | `node:24.19.0-alpine`（`npm ci` と `npm run build`） |
| 画面の配信 | `nginx:1.29.1-alpine` |
| PyMuPDF | `python:3.12.3-slim-bookworm` + `pymupdf==1.28.2` |
| PaddleOCR | `paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9` + `paddleocr==3.7.0` + `paddlex==3.7.2` |
| Stanza | `python:3.12.3-slim-bookworm` + `stanza==1.14.0` + `torch==2.15.0+cpu`（CPU 専用） |
| Ollama | `ollama/ollama:0.32.9` |
| 翻訳用 Ollama | `ollama/ollama:0.40.21`（PLaMo 3 の読み込みに 0.40 系が必要） |

モデルは次の Docker ボリュームに保存されます。

| ボリューム | 内容 |
| --- | --- |
| `paddle-models` | PaddleOCR のモデルと数式認識の PP-FormulaNet_plus-M |
| `ollama-models` | Qwen |
| `ollama-translate-models` | PLaMo 3 Translate（ライセンスに同意した場合のみ） |

Stanza のモデルは、イメージのビルド時に取得済みです。各ソフトウェアとモデルのライセンスは [THIRD_PARTY_NOTICES.md](../licenses/THIRD_PARTY_NOTICES.md) にあります。

## 設定

ポートやモデル名を変える場合は、`.env.example` を `.env` としてコピーして編集します。既定値のままなら `.env` は不要です。PDF はブラウザから読み込むため、PDF のフォルダを Docker にマウントする必要はありません。

## トラブルシューティング

### サービスが起動しない・状態が healthy にならない

`.\scripts\status.ps1` で状態を確認し、該当するサービスのログを見ます。

```powershell
docker compose logs --tail 80 paddle-ocr
```

### Ollama に接続できない・モデルが表示されない

画面右上の接続表示を押し、Ollama URL が `http://localhost:11434` であることを確認します。モデルの有無は、コンテナの中で確認します。

```powershell
docker compose exec ollama ollama list
```

`qwen2.5:7b-instruct` がなければ、`.\scripts\start.ps1` を実行し直すと取得します。その後、同じ設定の中の「モデル一覧を更新」を押します。

### 参考訳が PLaMo にならない

「参考訳」欄に、実際に使われた翻訳モデルが表示されます。「PLaMo 3 Translateを利用できなかったため自動で切り替えました」と表示される場合は、次を確認します。

- PLaMo を取得しているか（`docker compose exec ollama-translate ollama list`）。取得の方法は「[翻訳モデル PLaMo 3 Translate](#翻訳モデル-plamo-3-translate任意)」を参照してください。
- 翻訳用 Ollama が動いているか（`.\scripts\status.ps1`）。起動直後はモデルの読み込みに時間がかかります。一時的に切り替わった文は、同じ文をもう一度解析すると PLaMo で訳し直します。

### OCR・数式認識が使えない

`http://127.0.0.1:8008/health` の `gpuAvailable`、`modelLoaded`、`error` を確認してください。PaddleOCR は CPU では動作しません。Docker Desktop の GPU 設定と NVIDIA ドライバを確認し、復旧後に画面の「再確認」を押します。

### 複数の段・ページにまたがる選択ができない

`http://127.0.0.1:8009/health` を確認してください。PyMuPDF layout が止まっていると、段やページをまたぐ選択を正しく復元できず、画面に確認のメッセージが表示されます。

### 基本の骨格と Structure Tree が表示されない

`http://127.0.0.1:8010/health` を確認してください。`modelReady` が `false` の場合は、英語モデルの読み込みに失敗しています。

### PDF の文字を選択できない

PDF に文字情報（テキストレイヤー）が必要です。画像だけをスキャンした PDF には対応していません。パスワード保護、破損、特殊なレイアウトも原因になることがあります。

### 最初の解析が遅い

各モデルの初回の読み込みと、PDF の初回の解析には時間がかかります。同じモデルやページを続けて使う場合は、読み込み済みのものが再利用されます。

## 開発する場合

テストやビルドの方法など、開発者向けの情報は [CONTRIBUTING.md](CONTRIBUTING.md) にあります。
