# Paper Grammar Tutor

英語の科学技術論文を、英語のまま読み進めるための読解支援ツールです。PDF から選んだ英文について、文の骨格と構造、文脈に合った語彙、再利用できる表現・語法を示します。参考訳も表示できますが、全文翻訳ツールではありません。解析はすべて手元のコンピューターで行い、PDF や英文を外部のクラウドサービスへ送りません。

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

## 動作環境

Windows・Linux・macOS で動作します。実行モードは 2 つあります。

- **GPU モード**：OCR・数式認識と、解説を作る AI モデル（Qwen）を GPU で実行します。解析が速く、通常はこちらを使います。
- **CPU モード**：すべてを CPU で実行します。GPU がなくても使えます。モデルと機能は GPU モードと同じで、解析に時間がかかります（検証環境での目安は 1 文あたり 1〜2 分程度）。

| OS | CPU | GPU モード | CPU モード | 実機での検証 |
| --- | --- | --- | --- | --- |
| Windows 10 / 11 | x86-64 | ○（NVIDIA GPU） | ○ | 検証済み |
| Windows 11 | ARM64 | — | ○ | 未検証 |
| Linux | x86-64 | ○（NVIDIA GPU） | ○ | 未検証 |
| Linux | ARM64 | — | ○ | 未検証 |
| macOS | Apple Silicon | ○（Apple GPU） | ○ | 未検証 |
| macOS | Intel | — | ○ | 未検証 |

Windows x86-64 以外は、実機では検証していない試験対応です。macOS の GPU モードは、実機で未検証の開発版です。

### 必要なもの

| | Windows | Linux | macOS |
| --- | --- | --- | --- |
| 共通 | [Docker Desktop](https://www.docker.com/products/docker-desktop/)（WSL2 backend） | Docker Engine と Docker Compose（v2） | [Docker Desktop](https://www.docker.com/products/docker-desktop/) |
| GPU モードで追加 | NVIDIA GPU と NVIDIA ドライバ | NVIDIA GPU、NVIDIA ドライバ（R575 以降）、NVIDIA Container Toolkit | macOS 14.4 以降と [Ollama の macOS 版](https://ollama.com/download/mac) |

- **メモリ**：CPU モードでは、Docker に 16 GB 以上のメモリを割り当てることを推奨します（必須ではありません）。NVIDIA GPU の GPU モードは、VRAM 12 GB と 16 GB の GPU で検証しています。
- **ディスク**：Docker イメージとモデルのために、数十 GB の空き容量が必要です。
- Node.js や Python を個別にインストールする必要はありません。初回の起動時に、必要なイメージとモデル（Qwen 約 4.7 GB など）を自動で取得します。

## Quick Start

このリポジトリを clone するか、GitHub から ZIP をダウンロードして展開し、そのフォルダで起動スクリプトを実行します。GPU モードと CPU モードは、どちらか一方のコマンドを選んで起動します。起動が終わるとブラウザで <http://localhost:5173> が開きます。

### Windows（PowerShell）

```powershell
.\scripts\start.ps1          # GPU モード
.\scripts\start.ps1 -CPU     # CPU モード
.\scripts\stop.ps1           # 停止
```

### Linux

```bash
./scripts/start.sh           # GPU モード
./scripts/start.sh --cpu     # CPU モード
./scripts/stop.sh            # 停止
```

GPU モードでは、先に NVIDIA Container Toolkit を Docker に設定してください（[Linux の準備](docs/GETTING_STARTED.md#linux-の準備)）。

### macOS

```bash
bash scripts/macos.sh start      # GPU モード（Apple Silicon）
bash scripts/macos.sh stop       # GPU モードの停止

bash scripts/start.sh --cpu      # CPU モード（Apple Silicon・Intel）
bash scripts/stop.sh             # CPU モードの停止
```

GPU モードでは、Qwen を macOS 版の Ollama で、OCR と数式認識を macOS 上で直接実行します。そのほかの処理は Docker で動きます。2 つのモードは同時に起動できません。切り替えるときは、動いている方を停止してから起動します。

### 翻訳モデル PLaMo 3 Translate（任意）

参考訳と専門用語の訳に PLaMo 3 Translate を使うと、専門用語や数式を含む文の翻訳がより正確になります。PLaMo には本ソフトウェアとは別の **PLaMo Community License** が適用されます。[利用条件](licenses/plamo/README.md)を確認し、同意する場合のみ、起動のコマンドに次のオプションを付けます。モデル（約 1.8 GB）は公式配布元から取得されます。

| 起動スクリプト | 付けるオプション | 例 |
| --- | --- | --- |
| Windows（`start.ps1`） | `-AcceptPlamoLicense` | `.\scripts\start.ps1 -CPU -AcceptPlamoLicense` |
| Linux・macOS（`start.sh`、`macos.sh start`） | `--accept-plamo-license` | `bash scripts/macos.sh start --accept-plamo-license` |

同意しない場合は PLaMo を取得せず、参考訳と専門用語の訳は Qwen が作ります。PLaMo が一時的に使えないときも Qwen に切り替わります。どちらのモデルで訳したかは、参考訳の下に表示されます。

## ドキュメント

- [インストールと起動](docs/GETTING_STARTED.md)：Windows・Linux の準備、起動・停止・再ビルド、設定、トラブルシューティング
- [CPU モード](docs/CPU_MODE.md)：対応環境、必要なメモリ、処理時間、既知の制約
- [macOS の GPU モード](docs/MACOS.md)：Apple Silicon での起動と診断
- [使い方](docs/USAGE.md)：画面の各部分の読み方と、既知の制約
- [開発への参加](docs/CONTRIBUTING.md)：開発の進め方、テスト、ブランチと評価資産の規則
- [設計判断メモ](docs/design-notes.md)：PDF 選択と数式処理の設計判断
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
