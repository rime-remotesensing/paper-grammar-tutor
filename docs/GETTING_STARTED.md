# インストールと起動

## 推奨: Docker quick start

最初に検証したDocker配布環境は次のとおりです。

- Windows 10/11
- Docker Desktop（WSL2 backend）
- NVIDIA GPU（検証機: RTX 4070 Ti SUPER 16 GB）
- NVIDIA driver / Docker GPU passthrough
- Git、またはGitHub ZIP download

この方法ではNode.js、Python、venv、PyMuPDF、PaddlePaddle、PaddleOCR、Ollamaをhostへ個別installしません。Pythonを含むruntimeは各container内にあります。Conda / Minicondaは使用しません。

Docker Desktopを起動し、repository rootのPowerShellで実行します。

```powershell
.\scripts\start.ps1
```

scriptはDocker/Compose、使用port、6 serviceのhealth、Paddle GPUを検査します。使用中のportがあればPIDを表示して停止し、processを自動終了しません。PaddleOCR modelsと`qwen2.5:7b-instruct`が未取得の場合だけdownloadし、最後に`http://localhost:5173`を開きます。翻訳model PLaMo 3 Translate（任意、Built with PLaMo）は、PLaMo Community License（`licenses/plamo/`）に同意した場合のみ取得します（`.\scripts\start.ps1 -AcceptPlamoLicense`または`.env`の`PGT_PLAMO_LICENSE=accept`）。取得しない場合、参考訳と専門用語の訳はQwenが作成します。詳細はREADMEの「翻訳モデル PLaMo 3 Translate」を参照してください。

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

このscriptは`docker compose down`を実行します。`down -v`は使用せず、Paddle/Ollama model volumeを保持します。

状態確認:

```powershell
.\scripts\status.ps1
```

既定のlocalhost portsは次のとおりです。

| Service | URL / port |
| --- | --- |
| Web | `http://localhost:5173` |
| PaddleOCR | `http://127.0.0.1:8008` |
| PyMuPDF layout | `http://127.0.0.1:8009` |
| Stanza syntax | `http://127.0.0.1:8010` |
| Ollama | `http://localhost:11434` |
| 翻訳用Ollama（PLaMo 3 Translate、CPU） | `http://localhost:11436` |

Docker runtime authority:

| Role | Image / version |
| --- | --- |
| Frontend build | `node:24.19.0-alpine`（`npm ci` + `npm run build`） |
| Frontend runtime | `nginx:1.29.1-alpine` |
| PyMuPDF | `python:3.12.3-slim-bookworm` + `pymupdf==1.28.2` |
| PaddleOCR | `paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9` + `paddleocr==3.7.0` + `paddlex==3.7.2` |
| Stanza syntax | `python:3.12.3-slim-bookworm` + `stanza==1.14.0` + `torch==2.15.0+cpu`（CPU専用。CUDA runtimeなし） |
| Ollama | `ollama/ollama:0.32.9` |
| 翻訳用Ollama | `ollama/ollama:0.40.21`（CPU専用。PLaMo 3のtokenizerに0.40系が必要。1回の翻訳は8 thread） |

公式Paddle image内のPythonは3.10.12です。Paddle 3.3.1のcommit、CUDA 12.9、cuDNN 9.9は検証済みWindows runtimeと一致し、RTX 4070 Ti SUPER上でGPU inferenceを確認しています。Paddle modelは`paddle-models` volumeの`/root/.paddlex`、Ollama modelは`ollama-models` volumeの`/root/.ollama`に保持されます。

必要な場合は`.env.example`を`.env`へcopyしてportやmodel名を変更できます。既定値のままなら`.env`は不要です。PDFはbrowserからuploadされるため、host PDF directoryのmountは不要です。

Docker pathはmacOS GPU、AMD/Intel GPU、ARM、CPU-onlyをまだ検証していません。該当環境では、以下の手動setupを開発者向けfallbackとして使用してください。

## Advanced / developer setup（手動）

この手順は、WindowsとPowerShellでPaper Grammar Tutorをローカル起動するためのものです。開発者固有の絶対パスは使用しません。

## 1. Documented environment

このrepositoryで確認されている構成は次のとおりです。

| 項目 | Documented value |
| --- | --- |
| OS | Windows / PowerShell |
| Node.js | Viteの要件: `^20.19.0 || >=22.12.0`。開発時確認: `24.19.0` |
| npm | 開発時確認: `11.17.0` |
| Python | `3.12`（開発時確認: `3.12.3`） |
| Ollama model | `qwen2.5:7b-instruct`（`PGT_OLLAMA_MODEL` で変更可。画面ではこのmodelが既定で選択されます） |
| PyMuPDF | `1.28.2` |
| PaddleOCR | `3.7.0` |
| PaddlePaddle GPU | `3.3.1`、CUDA 12.9 build |

Node/Python packageの正確なversionは`package-lock.json`と各serviceの`requirements.txt`に固定されています。

## 2. 必要なソフトウェア

必須:

1. [Git](https://git-scm.com/download/win)
2. [Node.js](https://nodejs.org/)
3. [Python 3.12](https://www.python.org/downloads/)
4. [Ollama for Windows](https://ollama.com/download/windows)

機能別:

- PyMuPDF layout service: PDFのcross-block、multi-column、cross-page選択に必要です。GPUは不要です。
- Stanza syntax service: 英文の依存構造解析（Structure Tree、基本骨格の元になる解析）に必要です。GPUは不要です。
- PaddleOCR service: 高精度OCRと一部の欠落glyph回復に使用します。現在のservice実装はGPU専用です。
- Paddle非対応環境でも、serviceが利用できないときにUIから「ブラウザOCRを使う」を明示選択できます。ただしpure scan PDF全体を読み込めるようにする機能ではありません。

## 3. Cloneとfrontend dependencies

```powershell
git clone https://github.com/rime-remotesensing/paper-grammar-tutor.git
cd paper-grammar-tutor
npm ci
```

`npm ci`はrepository rootの`package-lock.json`を使用します。

## 4. Ollama model

Ollamaを起動し、modelを取得します。

```powershell
ollama pull qwen2.5:7b-instruct
```

Ollama desktop appが起動していない環境では、別terminalで次を実行します。

```powershell
ollama serve
```

確認:

```powershell
Invoke-RestMethod http://localhost:11434/api/tags
```

翻訳model PLaMo 3 Translateは任意です。使う場合は、PLaMo Community License（`licenses/plamo/LICENSE-ja.txt`）を確認して同意したうえで、Ollama 0.40.21以上を`http://localhost:11436`で動かし、公式配布元から取得します（`ollama pull hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M`）。11434のOllamaが0.40.21以上であれば、frontendの`VITE_PGT_TRANSLATION_OLLAMA_URL`をそちらに向けることもできます。使わない場合は何もしなくてよく、参考訳と専門用語の訳はQwenが作成します。

## 5. PyMuPDF layout service（推奨）

repository rootから実行します。

```powershell
cd services\pymupdf_layout
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\..
```

起動:

```powershell
.\services\pymupdf_layout\.venv\Scripts\python.exe .\services\pymupdf_layout\main.py
```

serviceは`127.0.0.1:8009`だけでlistenします。別terminalで確認します。

```powershell
Invoke-RestMethod http://127.0.0.1:8009/health
```

`status`が`ok`、`engine`が`pymupdf`なら起動しています。

> PyMuPDFはAGPLまたは商用licenseで提供されます。Paper Grammar Tutorのプロジェクト独自コードは`AGPL-3.0-only`で公開されています。公開・再配布時は、[LICENSE](../LICENSE)、[第三者通知](../THIRD_PARTY_NOTICES.md)、[PyMuPDF公式のlicense説明](https://pymupdf.readthedocs.io/en/latest/about.html#license-and-copyright)を確認してください。

## 6. Stanza syntax service（推奨）

repository rootから実行します。

```powershell
cd services\stanza_syntax
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -c "import stanza; stanza.download('en', package='default', processors='tokenize,pos,lemma,depparse')"
cd ..\..
```

起動:

```powershell
.\services\stanza_syntax\.venv\Scripts\python.exe .\services\stanza_syntax\main.py
```

serviceは`127.0.0.1:8010`だけでlistenします。別terminalで確認します。

```powershell
Invoke-RestMethod http://127.0.0.1:8010/health
```

`status`が`ok`、`modelReady`が`true`なら起動しています。初回起動時は英語modelのdownloadが発生するため時間がかかります（Docker配布ではimage build時に取得済みです）。詳細は[services/stanza_syntax/README.md](../services/stanza_syntax/README.md)を参照してください。

## 7. PaddleOCR service（対応GPUがある場合）

このserviceはCPUへ自動fallbackしません。検証済み構成は`paddlepaddle-gpu==3.3.1`のCUDA 12.9 buildです。RTX 4070 Ti SUPERで検証されていますが、特定のRTX製品名を必須条件とはしていません。

```powershell
cd services\paddle_ocr
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install paddlepaddle-gpu==3.3.1 -i https://www.paddlepaddle.org.cn/packages/stable/cu129/
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
cd ..\..
```

起動:

```powershell
.\services\paddle_ocr\.venv\Scripts\python.exe .\services\paddle_ocr\main.py
```

serviceは`127.0.0.1:8008`だけでlistenします。初回起動時はPaddleの公式model hubからOCR modelがダウンロードされるため、時間がかかります。

```powershell
Invoke-RestMethod http://127.0.0.1:8008/health
```

利用可能な状態では、`status: ok`、`gpuAvailable: true`、`modelLoaded: true`、`device: gpu`になります。

## 8. Frontendを起動

Python serviceとは別のterminalでrepository rootから実行します。

```powershell
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

ブラウザで次を開きます。

```text
http://127.0.0.1:5173
```

port 5173はローカルPython serviceのCORS設定と一致させる必要があります。

## 9. Startup checklist

- [ ] Ollamaが起動している
- [ ] `qwen2.5:7b-instruct`がinstallされている
- [ ] PyMuPDF layout serviceがport 8009で起動している
- [ ] Stanza syntax serviceがport 8010で起動している
- [ ] 高精度OCRを使う場合、PaddleOCR serviceがport 8008で起動している
- [ ] `npm ci`が完了している
- [ ] frontendがport 5173で起動している
- [ ] 画面上部のOllama接続とmodel選択を確認した

## 10. PowerShellの注意

PowerShell policyによって`npm.ps1`が拒否される場合は、policyをglobal変更せず次を使用できます。

```powershell
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

この手順ではvenvをactivateせず、`.venv\Scripts\python.exe`を直接実行するため、activation scriptのpolicy変更は不要です。activateしたい場合だけ、現在のterminal processに限定して次を使用してください。

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

## 11. Troubleshooting

### `npm`または`node`が見つからない

Node.jsをinstall後、PowerShellを開き直して`node --version`と`npm.cmd --version`を確認してください。

### Ollamaへ接続できない

Ollamaが起動していること、画面のOllama URLが`http://localhost:11434`であること、`/api/tags`へ応答があることを確認してください。

### modelが表示されない

`ollama list`で`qwen2.5:7b-instruct`を確認し、なければ`ollama pull qwen2.5:7b-instruct`を実行します。その後、画面でmodel一覧を再読み込みします。

### Paddle serviceが利用できない

`/health`の`gpuAvailable`、`modelLoaded`、`error`を確認してください。現在のserviceはCPUへ自動fallbackしません。Paddleが利用できない場合は、対象selectionで表示される「ブラウザOCRを使う」を必要に応じて選択します。

### PyMuPDF serviceが利用できない

`http://127.0.0.1:8009/health`を確認してください。service停止中は、cross-block/cross-page selectionを正しく再構成できず、画面に確認メッセージが表示されます。

### Stanza serviceが利用できない

`http://127.0.0.1:8010/health`を確認してください。`modelReady`が`false`の場合、englishモデルの読み込みに失敗しています。service停止中はStructure Treeと基本骨格の解析が行えません。

### PDF textを選択できない

現在のPDF flowはextractableなtext layerを必要とします。画像だけのpure scan PDFは未対応です。password保護、破損、特殊なlayoutも原因になり得ます。

### 最初の解析が遅い

Ollama modelの初回load、Stanza modelの初回load、PaddleOCR modelの初回download/load、初回PDF解析には時間がかかることがあります。同じmodelやpageの後続処理ではcacheが使われる箇所があります。

## 12. 開発時の検証

Frontend:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

PyMuPDF service:

```powershell
Push-Location .\services\pymupdf_layout
.\.venv\Scripts\python.exe -m pytest .\tests
Pop-Location
```

Stanza syntax service:

```powershell
Push-Location .\services\stanza_syntax
.\.venv\Scripts\python.exe -m pytest .\tests
Pop-Location
```

PaddleOCR service:

```powershell
Push-Location .\services\paddle_ocr
.\.venv\Scripts\python.exe -m pytest .\tests
Pop-Location
```

実論文fixtureはrepositoryへ含まれず、環境変数が未設定ならskipされます。詳細は各service directoryのREADMEを参照してください。
