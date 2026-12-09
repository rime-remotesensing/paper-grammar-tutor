# インストールと起動

Paper Grammar Tutorの実行環境はDockerです。web、PDFレイアウト解析、OCR・数式認識、構文解析、LLMの各serviceをDocker Composeで起動します。Node.js、Python、CUDA、Ollamaをhostへ個別にinstallする必要はありません。Dockerを使わないネイティブ実行の手順は提供していません。

## 動作環境

検証済みの環境は次のとおりです。

- Windows 10/11
- Docker Desktop（WSL2 backend）
- NVIDIA GPU（検証機: RTX 4070 Ti SUPER 16 GB、RTX 5070 12 GB）
- NVIDIA driver / Docker GPU passthrough
- Git、またはGitHub ZIP download

macOS、AMD/Intel GPU、ARM、GPUなしの環境は検証していません。PaddleOCRと数式認識はNVIDIA GPUを必要とします。

## 起動

Docker Desktopを起動し、repository rootのPowerShellで実行します。

```powershell
.\scripts\start.ps1
```

scriptはDocker/Compose、使用port、6 serviceのhealth、Paddle GPUを検査します。使用中のportがあればPIDを表示して停止し、processを自動終了しません。PaddleOCR modelsと`qwen2.5:7b-instruct`が未取得の場合だけdownloadし、最後に`http://localhost:5173`を開きます。

翻訳model PLaMo 3 Translate（任意、Built with PLaMo）は、PLaMo Community License（`licenses/plamo/`）に同意した場合のみ取得します（`.\scripts\start.ps1 -AcceptPlamoLicense`または`.env`の`PGT_PLAMO_LICENSE=accept`）。取得しない場合、参考訳と専門用語の訳はQwenが作成します。詳細はREADMEの「翻訳モデル PLaMo 3 Translate」を参照してください。

初回は大きなDocker imageとmodel dataを取得するため、ネットワーク環境により数分以上かかります。modelはnamed volumeへ保存され、通常の再起動では再downloadされません。

通常の起動と再buildは分かれています。

| 操作 | コマンド | 内容 |
| --- | --- | --- |
| 通常の起動 | `.\scripts\start.ps1` | 既存のimageで起動します。未作成のimageだけbuildします（初回）。 |
| 再build | `.\scripts\start.ps1 -Rebuild` | source更新後に全imageを再buildして起動します。 |
| 一部の再build | `.\scripts\start.ps1 -Rebuild -Service web,stanza-syntax` | 指定したserviceだけ再buildします。 |

再buildでは変更のないDocker layerを再利用します。Stanza imageはPyTorch（CPU版）、package、model、service codeの順にlayerを分けているため、codeだけの変更ではpackageとStanza modelを再downloadしません。Paddle・Ollamaのmodelはnamed volumeにあり、再buildの影響を受けません。

停止:

```powershell
.\scripts\stop.ps1
```

このscriptは`docker compose down`を実行します。`down -v`は使用せず、model volumeを保持します。

状態確認:

```powershell
.\scripts\status.ps1
```

## Serviceとport

| Service | URL / port | 実行 |
| --- | --- | --- |
| Web | `http://localhost:5173` | nginx |
| PaddleOCR・数式認識 | `http://127.0.0.1:8008` | GPU |
| PyMuPDF layout | `http://127.0.0.1:8009` | CPU |
| Stanza syntax | `http://127.0.0.1:8010` | CPU |
| Ollama（Qwen） | `http://localhost:11434` | GPU |
| 翻訳用Ollama（PLaMo 3 Translate） | `http://localhost:11436` | CPU、8 thread |

Docker runtime authority:

| Role | Image / version |
| --- | --- |
| Frontend build | `node:24.19.0-alpine`（`npm ci` + `npm run build`） |
| Frontend runtime | `nginx:1.29.1-alpine` |
| PyMuPDF | `python:3.12.3-slim-bookworm` + `pymupdf==1.28.2` |
| PaddleOCR | `paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9` + `paddleocr==3.7.0` + `paddlex==3.7.2` |
| Stanza syntax | `python:3.12.3-slim-bookworm` + `stanza==1.14.0` + `torch==2.15.0+cpu`（CPU専用。CUDA runtimeなし） |
| Ollama | `ollama/ollama:0.32.9` |
| 翻訳用Ollama | `ollama/ollama:0.40.21`（CPU専用。PLaMo 3のtokenizerに0.40系が必要） |

modelは次のnamed volumeに保持されます。

| Volume | 内容 |
| --- | --- |
| `paddle-models` | PaddleOCR・PP-FormulaNet_plus-Mのmodel（`/root/.paddlex`） |
| `ollama-models` | Qwen（`/root/.ollama`） |
| `ollama-translate-models` | PLaMo 3 Translate（`/root/.ollama`、ライセンスに同意した場合のみ） |

Stanzaのmodelはimage build時に取得済みです。

## 設定

必要な場合は`.env.example`を`.env`へcopyしてportやmodel名を変更できます。既定値のままなら`.env`は不要です。PDFはbrowserからuploadされるため、host PDF directoryのmountは不要です。

## Troubleshooting

### serviceが起動しない・healthにならない

`.\scripts\status.ps1`で状態を確認し、該当serviceのlogを見ます。

```powershell
docker compose logs --tail 80 paddle-ocr
```

### Ollamaへ接続できない・modelが表示されない

画面のOllama URLが`http://localhost:11434`であることを確認します。modelの有無はcontainer内で確認します。

```powershell
docker compose exec ollama ollama list
```

`qwen2.5:7b-instruct`がなければ、`.\scripts\start.ps1`を実行し直すと取得します。その後、画面でmodel一覧を再読み込みします。

### 参考訳がPLaMoにならない

参考訳欄に実際に使われた翻訳modelが表示されます。「PLaMo 3 Translateを利用できなかったため自動で切り替えました」と表示される場合は、次を確認します。

- PLaMoを取得しているか（`docker compose exec ollama-translate ollama list`）。ライセンスに同意して取得する方法は「起動」を参照してください。
- 翻訳用Ollamaがhealthか（`.\scripts\status.ps1`）。起動直後はmodelの読み込みに時間がかかります。一時的に切り替わった文は、同じ文をもう一度解析するとPLaMoで訳し直します。

### PaddleOCRが利用できない

`http://127.0.0.1:8008/health`の`gpuAvailable`、`modelLoaded`、`error`を確認してください。serviceはCPUへ自動fallbackしません。Docker DesktopのGPU passthroughとNVIDIA driverを確認し、復旧後に画面の「再確認」を押します。

### PyMuPDF serviceが利用できない

`http://127.0.0.1:8009/health`を確認してください。service停止中は、cross-block/cross-page selectionを正しく再構成できず、画面に確認メッセージが表示されます。

### Stanza serviceが利用できない

`http://127.0.0.1:8010/health`を確認してください。`modelReady`が`false`の場合、englishモデルの読み込みに失敗しています。service停止中はStructure Treeと基本骨格の解析が行えません。

### PDF textを選択できない

現在のPDF flowはextractableなtext layerを必要とします。画像だけのpure scan PDFは未対応です。password保護、破損、特殊なlayoutも原因になり得ます。

### 最初の解析が遅い

Ollama model、Stanza model、PaddleOCR modelの初回load、初回PDF解析には時間がかかることがあります。同じmodelやpageの後続処理ではcacheが使われる箇所があります。

## 開発時の検証

Frontendの型検査・lint・単体テスト・本番buildは、hostのNode.jsで実行します（開発用。製品の実行には不要です）。Node.jsのversionは`node:24.19.0`（Docker buildと同じ）を推奨します。

```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Python serviceのテストは、各serviceの製品imageの中で、作業中のsourceをread-onlyでmountして実行します。hostにPythonやvenvは不要です。

```powershell
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/pymupdf_layout:/app:ro" -w /app pymupdf-layout python -m pytest -q -p no:cacheprovider tests
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/stanza_syntax:/app:ro" -w /app stanza-syntax python -m pytest -q -p no:cacheprovider tests
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/paddle_ocr:/app:ro" -w /app paddle-ocr python -m pytest -q -p no:cacheprovider tests
```

sourceを変更したserviceは、確認後に`.\scripts\start.ps1 -Rebuild -Service <service>`で製品imageへ反映します。
