# インストールと起動

Windows と Linux では、Paper Grammar Tutor は Docker で動作します。画面、PDF レイアウト解析、OCR・数式認識、構文解析、LLM の各サービスを Docker Compose で起動します。Node.js、Python、CUDA、Ollama を個別にインストールする必要はありません。Windows と Linux で Docker を使わずに実行する手順は提供していません。

## 動作環境

| | Windows | Linux（試験対応） |
| --- | --- | --- |
| OS | Windows 10 / 11 | Ubuntu 22.04 LTS / 24.04 LTS（x86-64） |
| Docker | Docker Desktop（WSL2 backend） | Docker Engine と Docker Compose（v2 の plugin、`docker compose`） |
| GPU | NVIDIA GPU と、Docker から GPU を使える NVIDIA ドライバ | NVIDIA GPU、NVIDIA ドライバ、NVIDIA Container Toolkit |
| 起動スクリプト | `scripts/*.ps1`（PowerShell） | `scripts/*.sh`（bash） |
| 検証の状況 | 検証済み（RTX 4070 Ti SUPER 16 GB、RTX 5070 12 GB） | Windows 上の WSL2 の Docker Engine と Ubuntu 22.04 / 24.04 のユーザーランドで検証。ネイティブの Linux 実機では未検証 |

どちらも、リポジトリは Git で clone するか、GitHub から ZIP をダウンロードして展開します。Docker のイメージとモデルを合わせて約 80 GB の空き容量が必要です。

Linux は試験対応です。対象は、Ubuntu 22.04 LTS / 24.04 LTS（x86-64）で NVIDIA GPU を搭載した環境です。Linux 版は、Windows 版と同じ Docker イメージ、モデル、`compose.yaml` を使い、起動スクリプトだけを bash で用意しています。

Linux 版の検証の範囲は次のとおりです。

- 検証したこと：Windows 上の WSL2 の Docker Engine に対して、Ubuntu 22.04 / 24.04 の環境から起動・停止・状態確認のスクリプトを実行し、Ubuntu 24.04 の Linux 版 Chrome（headless）から画面を操作しました。解析結果は Windows 版と一致しました。
- 処理速度：解析サービスはどちらも同じ Docker Engine（WSL2）で動かし、Linux と Windows のクライアントから同じサービスに要求して比べたものです。ネイティブの Linux 実機での処理速度は測っていません。
- 未検証：ネイティブの Linux 実機（Linux カーネル上で直接動く Docker Engine、Linux 版の NVIDIA ドライバと NVIDIA Container Toolkit、Linux のデスクトップに表示したブラウザ）での動作は確認していません。

上の表は GPU モードの動作環境です。AMD・Intel の GPU は検証していません。GPU のない環境では、すべての処理を Docker の CPU で実行する CPU モード（`.\scripts\start.ps1 -CPU`、`./scripts/start.sh --cpu`）を使えます。CPU モードは Windows・Linux・macOS の x86-64 と ARM64 を対象とし、Windows（x86-64）で検証しました。Linux と macOS の実機、Windows の ARM64 の実機では未検証です。必要なメモリや処理時間は [CPU モード](CPU_MODE.md) を参照してください。

macOS では、Apple Silicon の GPU を使う GPU モード（[macOS の GPU モード](MACOS.md)）か、CPU モードを使います。このページの手順は Windows と Linux を対象としています。

## Windows の準備

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/) をインストールし、WSL2 backend を使う設定にします。
2. NVIDIA ドライバを最新にし、Docker Desktop から GPU を使えることを確認します。

## Linux の準備

Ubuntu 22.04 / 24.04 での手順です。各ソフトウェアの導入方法は、リンク先の公式の手順に従ってください。

1. **NVIDIA ドライバ**：PaddleOCR のイメージは CUDA 12.9 を使うため、CUDA 12.9 に対応したドライバ（R575 以降）が必要です。Ubuntu では `sudo ubuntu-drivers install` などで導入し、`nvidia-smi` で GPU が表示されることを確認します。
2. **Docker Engine と Docker Compose**：[Docker の公式の手順](https://docs.docker.com/engine/install/ubuntu/)で、Docker の apt リポジトリから `docker-ce` と `docker-compose-plugin` を導入します。Ubuntu の `docker.io` パッケージと、v1 の `docker-compose` コマンドでは検証していません。
3. **sudo なしで docker を使う設定**：`sudo usermod -aG docker $USER` を実行し、ログインし直します（[公式の説明](https://docs.docker.com/engine/install/linux-postinstall/)）。
4. **NVIDIA Container Toolkit**：[NVIDIA の公式の手順](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html)で導入し、Docker に設定します。設定を反映するため、設定の後に Docker デーモンを必ず再起動します（下のコードの 2 行目）。

   ```bash
   sudo nvidia-ctk runtime configure --runtime=docker
   sudo systemctl restart docker
   docker run --rm --gpus all ubuntu nvidia-smi
   ```

   最後のコマンドで GPU が表示されれば準備完了です。表示されない場合は、Docker デーモンを再起動したかを確認してください。
5. **その他**：`bash` と、`curl` または `wget` を使います（Ubuntu には通常含まれます）。ブラウザは Google Chrome などの Chromium 系を使ってください（Floating Analysis は Chromium 系のブラウザの機能を使います）。画面の日本語が正しく表示されない場合は、`sudo apt install fonts-noto-cjk` で日本語フォントを追加します。

## 起動

| | Windows | Linux |
| --- | --- | --- |
| 開く場所 | Docker Desktop を起動し、リポジトリのフォルダで PowerShell を開く | リポジトリのディレクトリで端末を開く |
| 起動 | `.\scripts\start.ps1` | `./scripts/start.sh` |

起動スクリプトは、Docker と Docker Compose が使えることを確認してから 6 つのサービスを起動し、すべてが動作するまで待ちます。PaddleOCR が GPU を使えること、Stanza が設定どおりのモデルを読み込んだことも確認します。PaddleOCR のモデルと `qwen2.5:7b-instruct` が未取得の場合だけダウンロードし、最後に <http://localhost:5173> をブラウザで開きます。Linux では、デスクトップの環境があれば `xdg-open` でブラウザを開き、ない場合は URL を表示します。

初回は大きな Docker イメージとモデルを取得するため、ネットワーク環境によっては数分以上かかります。モデルは Docker ボリュームに保存され、通常の再起動では再ダウンロードされません。

### 翻訳モデル PLaMo 3 Translate（任意）

参考訳と専門用語の訳に、翻訳モデル PLaMo 3 Translate（Built with PLaMo）を使えます。PLaMo には本ソフトウェアとは別の PLaMo Community License が適用されます。[利用条件](../licenses/plamo/README.md)を確認し、同意する場合のみ、次のどちらかで起動します。

| Windows | Linux |
| --- | --- |
| `.\scripts\start.ps1 -AcceptPlamoLicense` | `./scripts/start.sh --accept-plamo-license` |

または、`.env` に `PGT_PLAMO_LICENSE=accept` を書いてから通常どおり起動します。モデル（約 1.8 GB）は公式配布元から取得されます。同意しない場合は取得されず、参考訳と専門用語の訳は Qwen が作成します。

### 起動と再ビルド

通常の起動と再ビルドは分かれています。

| 操作 | Windows | Linux | 内容 |
| --- | --- | --- | --- |
| 通常の起動 | `.\scripts\start.ps1` | `./scripts/start.sh` | 既存のイメージで起動します。まだないイメージだけをビルドします（初回）。 |
| 再ビルド | `.\scripts\start.ps1 -Rebuild` | `./scripts/start.sh --rebuild` | ソースを更新した後、すべてのイメージを再ビルドして起動します。 |
| 一部の再ビルド | `.\scripts\start.ps1 -Rebuild -Service web,stanza-syntax` | `./scripts/start.sh --rebuild --service web,stanza-syntax` | 指定したサービスだけを再ビルドします。 |
| ブラウザを開かない | `.\scripts\start.ps1 -NoBrowser` | `./scripts/start.sh --no-browser` | 起動だけを行います。 |
| CPU モード | `.\scripts\start.ps1 -CPU` | `./scripts/start.sh --cpu` | GPU を使わず、すべてを CPU で実行します（[CPU モード](CPU_MODE.md)）。ほかのオプションと組み合わせられます。 |

Linux の起動スクリプトのオプションは `./scripts/start.sh --help` で確認できます。

再ビルドでは、変更のない Docker のレイヤーを再利用します。Stanza のイメージは、PyTorch（CPU 版）、パッケージ、モデル、サービスのコードの順にレイヤーを分けているため、コードだけを変更した場合はパッケージと Stanza のモデルを再ダウンロードしません。PaddleOCR と Ollama のモデルは Docker ボリュームにあり、再ビルドの影響を受けません。

### 停止と状態確認

| 操作 | Windows | Linux |
| --- | --- | --- |
| 停止 | `.\scripts\stop.ps1` | `./scripts/stop.sh` |
| 状態確認 | `.\scripts\status.ps1` | `./scripts/status.sh` |

停止スクリプトは `docker compose down` を実行します。`-v` は付けないため、モデルを保存したボリュームは残ります。状態確認スクリプトは、実行モード（GPU モードまたは CPU モード）、各サービスの状態、取得済みのモデルを表示します。停止と状態確認は、動いているモードを自動で判定します。

## サービスとポート

GPU モードの構成です。CPU モードでは、PaddleOCR と Ollama（Qwen）も CPU で実行します。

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
| PaddleOCR（CPU モード） | `python:3.12.3-slim-bookworm` + `paddlepaddle==3.2.2`（CPU 版） + `paddleocr==3.7.0` + `paddlex==3.7.2` |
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

`.\scripts\status.ps1`（Linux では `./scripts/status.sh`）で状態を確認し、該当するサービスのログを見ます。

```powershell
docker compose logs --tail 80 paddle-ocr
```

### Ollama に接続できない・モデルが表示されない

画面右上の接続表示を押し、Ollama URL が `http://localhost:11434` であることを確認します。モデルの有無は、コンテナの中で確認します。

```powershell
docker compose exec ollama ollama list
```

`qwen2.5:7b-instruct` がなければ、起動スクリプト（`.\scripts\start.ps1` または `./scripts/start.sh`）を実行し直すと取得します。その後、同じ設定の中の「モデル一覧を更新」を押します。

### 参考訳が PLaMo にならない

「参考訳」欄に、実際に使われた翻訳モデルが表示されます。「PLaMo 3 Translateを利用できなかったため自動で切り替えました」と表示される場合は、次を確認します。

- PLaMo を取得しているか（`docker compose exec ollama-translate ollama list`）。取得の方法は「[翻訳モデル PLaMo 3 Translate](#翻訳モデル-plamo-3-translate任意)」を参照してください。
- 翻訳用 Ollama が動いているか（`.\scripts\status.ps1` または `./scripts/status.sh`）。起動直後はモデルの読み込みに時間がかかります。一時的に切り替わった文は、同じ文をもう一度解析すると PLaMo で訳し直します。

### OCR・数式認識が使えない

`http://127.0.0.1:8008/health` の `device`、`gpuAvailable`、`modelLoaded`、`error` を確認してください。CPU モードでは `device` が `cpu`、`gpuAvailable` が `false` で正常です（`modelLoaded` が `true` であることを確認します）。GPU モードでは `gpuAvailable` が `true` である必要があります。Windows では Docker Desktop の GPU 設定と NVIDIA ドライバを、Linux では NVIDIA ドライバと NVIDIA Container Toolkit の設定（[Linux の準備](#linux-の準備)の 4.）を確認し、復旧後に画面の「再確認」を押します。

### 複数の段・ページにまたがる選択ができない

`http://127.0.0.1:8009/health` を確認してください。PyMuPDF layout が止まっていると、段やページをまたぐ選択を正しく復元できず、画面に確認のメッセージが表示されます。

### 基本の骨格と Structure Tree が表示されない

`http://127.0.0.1:8010/health` を確認してください。`modelReady` が `false` の場合は、英語モデルの読み込みに失敗しています。

### Linux：docker を実行する権限がない

`permission denied while trying to connect to the Docker daemon socket` と表示される場合は、[Linux の準備](#linux-の準備)の 3. を行い、ログインし直します。Docker Engine が止まっている場合は `sudo systemctl start docker` で起動します。

### Linux：スクリプトを実行できない

`Permission denied` の場合は `bash scripts/start.sh` で実行するか、`chmod +x scripts/*.sh` で実行権限を付けます。`$'\r': command not found` の場合は、改行コードが CRLF に変わっています。Windows のエディタで保存し直したファイルを Linux にコピーした場合などに起こります。`.gitattributes` により `*.sh` は Windows でも LF で取り出されるため、Linux 上で `git clone` し直すか、GitHub の ZIP を展開し直してください。

### PDF の文字を選択できない

PDF に文字情報（テキストレイヤー）が必要です。画像だけをスキャンした PDF には対応していません。パスワード保護、破損、特殊なレイアウトも原因になることがあります。

### 最初の解析が遅い

各モデルの初回の読み込みと、PDF の初回の解析には時間がかかります。同じモデルやページを続けて使う場合は、読み込み済みのものが再利用されます。

## 開発する場合

テストやビルドの方法など、開発者向けの情報は [CONTRIBUTING.md](CONTRIBUTING.md) にあります。
