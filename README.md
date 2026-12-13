# Paper Grammar Tutor

英語の科学技術論文を、英語のまま読み進めるための読解支援ツールです。PDF から選んだ英文について、文の骨格と構造、文脈に合った語彙、再利用できる表現・語法を示します。参考訳も表示できますが、全文翻訳ツールではありません。解析はすべて手元のコンピューターで行います。

![デモ用の架空の論文のPDFを読みながら、選択した英文の基本の骨格、Structure Tree、原文のハイライト、選択した部分の読み方を確認している画面](docs/images/analysis.png)

*PDF を読みながら、選択した英文の文の構造と、原文のハイライト、選択した部分の読み方を確認する画面。*

![デモ用の架空の論文から取った英文を、テキスト解析モードで、英文と基本の骨格、Structure Tree、語彙、表現・語法を並べて確認している画面](docs/images/text-workspace.png)

*テキスト解析モードで、英文と骨格、文の構造、語彙、表現・語法を並べて確認する画面。*

画面例の論文は、デモンストレーション用に作成した架空の科学技術論文（[`docs/demo/demo-paper.pdf`](docs/demo/demo-paper.pdf)）です。タイトル、著者、本文、数式、図表、データ、参考文献はすべて架空のもので、実在の論文・出版社・学術誌とは関係ありません。

## 主な機能

- **PDF からの英文選択**：段組みやページをまたいでも、読む順に英文を復元します。ヘッダー・フッター・行末のハイフンも処理します。
- **構文解析と Structure Tree**：文の基本の骨格（S・V・O・C など）と、節や修飾の関係を階層で表示します。
- **語彙・表現・文法解説**：文脈に合った意味と品詞、文中の働き、論文で使える表現、選択した部分の読み方を示します。
- **数式の認識と LaTeX 表示**：PDF の数式を LaTeX に変換し、入力欄で編集できます。解析結果でも数式として表示します。
- **日本語訳と専門用語の訳**：翻訳モデル PLaMo 3 Translate（任意）または Qwen が、参考訳と専門用語の訳を作ります。
- **Floating Analysis**：解析結果を別ウィンドウに表示し、PDF を読みながら参照できます。
- **ローカル処理**：PDF や英文を外部のクラウドサービスへ送りません。

## 動作環境

| | Windows | Linux（試験対応） |
| --- | --- | --- |
| OS | Windows 10 / 11 | Ubuntu 22.04 LTS / 24.04 LTS（x86-64） |
| Docker | Docker Desktop（WSL2 backend） | Docker Engine、Docker Compose（v2）、NVIDIA Container Toolkit |
| GPU | NVIDIA GPU と NVIDIA ドライバ（検証機：VRAM 12 GB と 16 GB） | NVIDIA GPU と NVIDIA ドライバ（CUDA 12.9 対応、R575 以降） |

Windows と Linux の製品版は Docker で動作します。Node.js、Python、Ollama などを個別にインストールする必要はありません。Windows と Linux は同じ Docker イメージとモデルを使います。

Linux 対応は試験対応です。対象は、Ubuntu 22.04 LTS / 24.04 LTS（x86-64）で NVIDIA GPU を搭載した環境です。Windows 上の WSL2 の Docker Engine と Ubuntu 22.04 / 24.04 のユーザーランドで検証しましたが、**ネイティブの Linux 実機では未検証**です（[詳細](docs/GETTING_STARTED.md#動作環境)）。

### CPU モード

GPU のない環境では、すべての処理を Docker の CPU で実行する **CPU モード**を使えます。Windows・Linux・macOS で同じ構成（`compose.yaml` と `compose.cpu.yaml`）を使います。モデル、プロンプト、推論設定、機能は GPU モードと同じで、処理時間が長くなります。Qwen が生成する文言は解析のたびに変わることがあり、GPU モードと完全に同じ結果になるとは限りません。

| OS | CPU | 起動 | 検証の状況 |
| --- | --- | --- | --- |
| Windows 10 / 11 | x86-64 | `.\scripts\start.ps1 -CPU` | 検証済み |
| Windows 11 | ARM64 | `.\scripts\start.ps1 -CPU` | 実機では未検証 |
| Linux | x86-64 / ARM64 | `./scripts/start.sh --cpu` | 実機では未検証 |
| macOS | Apple Silicon / Intel | `./scripts/start.sh --cpu` | 実機では未検証 |

- メモリ：Docker に 16 GB 以上を推奨します（すべてのモデルを読み込んだときの実測の最大は 13.1 GiB）。
- 処理時間（検証機の 8 コア 16 スレッドの CPU）：1 文の解析が終わるまで約 50〜120 秒（GPU モードでは 4〜10 秒）、起動後の最初の 1 文は約 145 秒です。ページの OCR は 1〜6 秒、数式 1 つは中央値 2.2 秒です。

詳細は [CPU モード](docs/CPU_MODE.md) を参照してください。

## Quick Start

Apple Silicon向けmacOS版は、Windows・Linux版と同じCPU・GPUの役割分担を目標とした、実機未検証の開発版です。macOS実機での動作、GPU配置、処理速度、認識精度は未検証で、動作保証はありません。導入・実機検証手順は [macOS対応](docs/MACOS.md) を参照してください。

### Windows

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/) をインストールし、WSL2 backend と GPU を使える状態にします。
2. このリポジトリを clone するか、ZIP をダウンロードして展開します。
3. リポジトリのフォルダで PowerShell を開き、起動します。

   ```powershell
   .\scripts\start.ps1
   ```

4. ブラウザで <http://localhost:5173> を開きます。

### Linux（試験対応）

1. NVIDIA ドライバ、Docker Engine と Docker Compose、NVIDIA Container Toolkit を導入します。NVIDIA Container Toolkit を Docker に設定した後は、Docker デーモンを再起動します（`sudo systemctl restart docker`）。手順は [Linux の準備](docs/GETTING_STARTED.md#linux-の準備) にあります。
2. このリポジトリを clone します。
3. リポジトリのディレクトリで起動します。

   ```bash
   ./scripts/start.sh
   ```

4. ブラウザで <http://localhost:5173> を開きます。

初回は Docker イメージとモデル（Qwen2.5 約 4.7 GB など）を取得するため、時間がかかります。

### 翻訳モデル PLaMo 3 Translate を使う場合（任意）

参考訳と専門用語の訳に PLaMo 3 Translate を使うと、専門用語や数式を含む文の翻訳がより正確になります。PLaMo には本ソフトウェアとは別の **PLaMo Community License** が適用されます。[利用条件](licenses/plamo/README.md)を確認し、同意する場合のみ、次のように起動します。モデル（約 1.8 GB）は公式配布元から取得されます。

```powershell
.\scripts\start.ps1 -AcceptPlamoLicense       # Windows
```

```bash
./scripts/start.sh --accept-plamo-license     # Linux
```

同意しない場合は、通常どおり（`.\scripts\start.ps1` または `./scripts/start.sh`）起動します。PLaMo は取得されず、参考訳と専門用語の訳は Qwen が作ります。

停止・再ビルド・設定・トラブルシューティングは [インストールと起動](docs/GETTING_STARTED.md) を参照してください。

## Architecture

すべてのサービスが手元の Docker 上で動作します。

| サービス | 役割 | 実行 |
| --- | --- | --- |
| Web | 画面（React + Vite）。PDF ビューアと解析結果の表示 | nginx |
| PyMuPDF layout | PDF から英文を読む順に復元し、数式の位置を特定 | CPU |
| PaddleOCR | OCR による読み直しと、数式の LaTeX 認識（PP-FormulaNet_plus-M） | GPU |
| Stanza syntax | 英文の依存構造解析。基本の骨格と Structure Tree の元になる解析 | CPU |
| Ollama（Qwen2.5 7B Instruct） | 語彙・表現・読み方の解説 | GPU |
| 翻訳用 Ollama（PLaMo 3 Translate 2B） | 参考訳と専門用語の訳（任意） | CPU |

## Documentation

- [インストールと起動](docs/GETTING_STARTED.md)：起動・停止・再ビルド、設定、トラブルシューティング
- [使い方](docs/USAGE.md)：画面の各部分の読み方と、既知の制約
- [開発への参加](docs/CONTRIBUTING.md)：開発の進め方、テスト、ブランチと作業ディレクトリの規則
- [設計判断メモ](docs/design-notes.md)：PDF 選択と数式処理の設計判断
- [評価パイプライン](benchmark/README.md)：解析方式の評価と、その再実行の方法（`develop` ブランチのみ）
- [第三者ライセンス](licenses/THIRD_PARTY_NOTICES.md)：依存ソフトウェアとモデルのライセンス

## License

### Paper Grammar Tutor

Paper Grammar Tutor 独自のコードは [GNU Affero General Public License v3.0 only](LICENSE)（`AGPL-3.0-only`）で公開しています。

第三者のソフトウェア、同梱アセット、学習済みモデルには、それぞれのライセンスが適用されます。一覧は [THIRD_PARTY_NOTICES.md](licenses/THIRD_PARTY_NOTICES.md) にあります。

### PLaMo 3 Translate

**Built with PLaMo**

- 翻訳モデル PLaMo 3 Translate（株式会社Preferred Networks）には、本体の AGPL-3.0-only ではなく **PLaMo Community License** が適用されます。AGPL へ再ライセンスされることはありません。
- PLaMo は任意の機能です。モデルの重みは本リポジトリに含まれず、利用者がライセンスに同意した場合だけ公式配布元から取得されます。
- 商用目的での利用（組織内部での利用を含む）、翻訳結果の公表、翻訳結果の学習への利用などには条件があります。

| 資料 | リンク |
| --- | --- |
| ライセンス原文（日本語） | [licenses/plamo/LICENSE-ja.txt](licenses/plamo/LICENSE-ja.txt) |
| ライセンス原文（英語） | [licenses/plamo/LICENSE-en.txt](licenses/plamo/LICENSE-en.txt) |
| 利用条件の要約 | [licenses/plamo/README.md](licenses/plamo/README.md) |
| 公式モデル配布元 | <https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF> |
