# Paper Grammar Tutor

## Quick start（Docker）

Paper Grammar Tutorの実行環境はDockerです。対応環境はWindows 10/11、Docker Desktop（WSL2 backend）、NVIDIA GPUです。Node.js、Python、Ollamaを個別にインストールする必要はありません。Dockerを使わないネイティブ実行の手順は提供していません。

1. [Docker Desktop](https://www.docker.com/products/docker-desktop/) をインストールし、WSL2 backend と NVIDIA GPU support を利用できる状態にします。
2. このrepositoryをcloneするか、GitHubのZIPを展開します。
3. repository rootのPowerShellで次を実行します。

```powershell
.\scripts\start.ps1
```

初回はDocker images、PaddleOCR models、`qwen2.5:7b-instruct`（約4.7 GB）をdownloadするため時間がかかります。起動後は [http://localhost:5173](http://localhost:5173) を開きます。

### 翻訳モデル PLaMo 3 Translate（任意、Built with PLaMo）

参考訳と専門用語の訳には、株式会社Preferred Networksの翻訳モデル [PLaMo 3 Translate 2B](https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF)（約1.8 GB、CPUで実行）を使えます。このモデルにはPaper Grammar Tutorとは別の **PLaMo Community License** が適用されます。リポジトリとDocker imageにはモデルを含めていません。

1. [`licenses/plamo/LICENSE-ja.txt`](licenses/plamo/LICENSE-ja.txt)（英語版は[`LICENSE-en.txt`](licenses/plamo/LICENSE-en.txt)）を読み、条件を確認します。要点は[License](#plamo-3-translatebuilt-with-plamo)にまとめています。
2. 同意する場合のみ、次のどちらかで起動します。モデルはPFNの公式配布元から取得されます。

```powershell
.\scripts\start.ps1 -AcceptPlamoLicense
```

または `.env` に `PGT_PLAMO_LICENSE=accept` を書いて `.\scripts\start.ps1` を実行します。

同意しない場合、モデルは取得されません。その場合、参考訳と専門用語の訳はQwenが作成します。PLaMoを取得した後も、翻訳サービスに接続できないときや、PLaMoの出力が検査（数式・プレースホルダ・中国語）に通らないときは、自動的にQwenの訳に戻ります。実際に使われた翻訳モデルは、解析結果の「参考訳」欄に表示されます。

停止:

```powershell
.\scripts\stop.ps1
```

通常の停止ではmodel cacheを削除しません。状態確認には`.\scripts\status.ps1`を使用できます。

通常の起動（`.\scripts\start.ps1`）は既存のDocker imageを使い、再buildしません（未作成のimageだけbuildします）。sourceを更新した後は`.\scripts\start.ps1 -Rebuild`（一部だけなら`-Rebuild -Service web,stanza-syntax`）で再buildします。変更のないlayer（install済みpackage、Stanza model）はcacheを再利用します。詳細は[インストールと起動](docs/GETTING_STARTED.md)を参照してください。

Paper Grammar Tutorは、日本語話者が英語論文を英語のまま読み進めるための、local-firstな学術英語リーディング支援ツールです。全文を日本語へ置き換えるのではなく、英文の構造、英語の語順、学術語彙、再利用できる語法を理解することを助けます。全文翻訳ツールではありません。

現在の実装は、通常のPDF学術論文選択・解析・Structure Tree表示という主要な学習flowについて機能的に完成しています。個人の研究・学習用途のローカルアプリとして開発されており、production-stableな商用SaaSのような継続運用保証を伴うリリースではありません。既知の制約は[このREADME末尾](#現在の主な制約)を参照してください。

## このアプリが目指すもの

主目的は、翻訳結果や文法用語の一覧を提示することではありません。

- 英語論文の構造を視覚的に確認する
- 英語を左から読むときの意味の積み上げ方を学ぶ
- 文脈に沿った学術語彙と品詞を確認する
- `be based on ~`など、別の論文でも使える表現・語法を学ぶ

参考訳は補助情報として折りたたまれており、最初から全文訳に依存しないUIになっています。

## 主な機能

- ブラウザ内PDF viewerとPDF text selection
- 単段・多段組み、ページをまたぐ英文選択
- 画面幅に応じて調整できるPDF/解析paneのresponsive workspace
- ローカルPyMuPDFサービスによるreading-order reconstruction
- 必要箇所だけを補うPaddleOCR
- ローカルOllama（`qwen2.5:7b-instruct`）とローカルStanza依存構造解析による英文解析
- 文の基本骨格（S / V / IO / O / C）
- 節の並列関係・列挙・非定形修飾（分詞構文など）を反映した階層的なStructure Tree
- Tree nodeのhover preview、click pinning、Escapeによる解除
- Treeと連動した原英文span highlight
- Treeと連動した「選択した部分の読み方」
- Tree未選択時は文全体、選択時は該当spanだけを示す語彙カード
- 名詞・動詞・形容詞・副詞・句などの品詞表示
- `respectively`のような、論文読解に重要な関係語彙
- Tree選択に左右されず残る「表現・語法」
- PDFから選択した数式のLaTeX変換（PP-FormulaNet_plus-M、GPU）と、英文入力欄でのLaTeX（`$...$` / `$$...$$`）編集
- 入力欄直下のKaTeXプレビュー、骨格・Tree・読み方・Floating Analysisでの数式表示（ローカルbundle、CDN不要）
- 数式を解析内部ではplaceholderとして扱う、数式周辺英文の安全な処理

## 学術論文PDFへの対応

学術論文PDFは、段組みやレイアウトの都合で本文が断片化して埋め込まれていることが多く、そのままでは正しい英文として選択・解析できません。Paper Grammar Tutorはローカル処理でこれを補います。

- 複数のtext blockに分割された本文を、reading orderに沿って一つの英文へ再構成
- 度記号・上付き文字・単位などの科学表記を、周辺の英文と整合する形で復元
- 行末・ページ末のハイフンを文書内の語と英語辞書で判定し、分割語は結合、`mini-batch`のような複合語は保持
- ヘッダー・フッター・ページ番号・欄外の縦書き表記を本文から除外
- 数式はPDFのフォント情報から位置を特定して画像として切り出し、LaTeXへ変換。認識できない数式も脱落させず「未認識」として残す
- 数式は解析内部で安全なplaceholderとして扱い、本文の英文解析を妨げない
- ネイティブPDF text layerが不完全・欠落している箇所だけ、ローカルOCR（PaddleOCR）で補完

いずれもクラウドへ送信せず、ローカルサービス上で完結します。

## 学習UIの関係

```text
Structure Tree
  └─ 選択したnodeを読解の基準にする

英文
  └─ nodeが参照するsource spanをhighlight

選択した部分の読み方
  └─ Treeの選択spanに連動

語彙（品詞つき）
  └─ Tree未選択: 文全体
  └─ Tree選択中: 選択span内

表現・語法
  └─ Treeとは独立し、文全体の学習項目として表示
```

## Local-first processing

通常利用に外部クラウドLLMは必要ありません。

- Ollamaによる文解析（読解説明・語彙・表現の生成）はローカルで実行されます。
- 英文の依存構造解析（Structure Tree、基本骨格の元になる解析）はローカルStanza serviceが担当します。
- PDF layout処理とPaddleOCRは`127.0.0.1`上のローカルサービスです。
- PDFはブラウザからローカルPyMuPDFサービスへ渡され、メモリ上で処理されます。
- Ollama modelとPaddleのmodel weightは初回セットアップ時に公式配布元からダウンロードされます。翻訳モデルPLaMo 3 Translateは、PLaMo Community Licenseへの同意を明示した場合（`-AcceptPlamoLicense`または`PGT_PLAMO_LICENSE=accept`）に限り取得されます。Stanzaの英語モデルはDocker配布ではimage build時に取得済みです。

これはネットワークやOS全体について完全なprivacyを保証する表明ではありません。利用する依存ソフトウェアとローカル環境の設定も確認してください。

## Architecture

すべてのサービスがローカルで動作します。外部クラウドAPIには依存しません。

| Component | 役割 |
| --- | --- |
| Web frontend | React + Vite製のSPA。PDF viewer、Structure Tree、解析結果表示 |
| PyMuPDF layout service | PDFのtext block抽出とreading-order再構成、断片化した英文・科学表記の復元 |
| Stanza syntax service | 英文の依存構造解析。Structure Tree・基本骨格（S/V/IO/O/C）の元になる解析authority |
| PaddleOCR service | ネイティブPDF text layerが不完全な箇所を補う高精度OCRと、数式画像のLaTeX認識（GPU） |
| Ollama（`qwen2.5:7b-instruct`、GPU） | 読解説明・語彙の選定と一般語の意味・表現/語法の生成。PLaMoを使えない場合は参考訳と専門用語の訳も作成 |
| 翻訳用Ollama（PLaMo 3 Translate 2B、CPU、Built with PLaMo） | 参考訳と専門用語の訳（任意、PLaMo Community License） |

frontendは各local serviceへHTTPで接続します。詳細な内部設計は[docs/design-notes.md](docs/design-notes.md)を参照してください。

## はじめる

- [インストールと起動](docs/GETTING_STARTED.md)
- [Paper Grammar Tutorの使い方](docs/USAGE.md)

## Development / Tests

Frontend:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

FrontendはhostのNode.jsで実行します（開発用）。各Python service（`services/pymupdf_layout`、`services/stanza_syntax`、`services/paddle_ocr`）の`pytest`は、そのserviceの製品Docker imageの中で実行します。hostにPythonやvenvは不要です。手順は[インストールと起動](docs/GETTING_STARTED.md)の「開発時の検証」を参照してください。開発の進め方は[CONTRIBUTING.md](CONTRIBUTING.md)にあります。

## 現在の主な制約

- AIによる文法解析と読解説明は常に正しいとは限りません。原文を優先してください。
- 対象言語は英語論文です。Stanza依存構造解析は英語モデルのみを使用します。
- text layerを持たないpure scan PDFは、PDF選択フローの対象外です。
- 数式本体の理解、LaTeX化、MathML化は行いません。
- 複雑な数式配置や未検証のPDF layoutでは安全に停止する場合があります。
- 高精度PaddleOCRサービスは、現在の実装では対応するNVIDIA/CUDA環境を必要とします。
- 複数ページにまたがる選択のOCR再読込には対応していません。

## License

Paper Grammar Tutorのプロジェクト独自コードは、[GNU Affero General Public License v3.0 only](LICENSE)（`AGPL-3.0-only`）の下で公開されています。

第三者コンポーネントおよび同梱アセットには、それぞれの上流ライセンスが適用されます。詳細は[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)を参照してください。

内部の設計経緯は[docs/design-notes.md](docs/design-notes.md)に保存しています。

### PLaMo 3 Translate（Built with PLaMo）

**Built with PLaMo**

翻訳モデルPLaMo 3 Translate（株式会社Preferred Networks）には、Paper Grammar TutorのAGPL-3.0-onlyではなく、**PLaMo Community License**が適用されます。AGPLへ再ライセンスされることはありません。

- ライセンス原文：[`licenses/plamo/`](licenses/plamo/)に、日本語・英語の原文（2026年11月17日改定版）を保存しています。最新版は[PFN公式リポジトリ](https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF/blob/main/LICENSE/ja)で確認してください。
- 公式配布元：<https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF>
- 本リポジトリ、Docker image、配布物には、PLaMoのモデルの重みもDocker volumeも含めていません。利用者がライセンスに同意したうえで、公式配布元から自分で取得します。

以下は、利用者が確認すべき主な条件の要約です。法的な判断には原文が優先します。

- **利用者の条件**：18歳以上、または居住国で単独で契約できる年齢であることが必要です。それ以外の場合は、親権者・法定代理人の同意が必要です（第2条）。
- **個人・学術利用**：無償です。登録は不要です（第3条）。
- **商用目的**：次の両方を満たす場合に限り利用できます（第3条第3項）。条件を満たさない場合は、PFNから商用ライセンスを取得する必要があります。
  - PFNの[公式登録ページ](https://forms.gle/mTL8tBLrMYXKNZD56)への事前登録。
  - 利用者または関係会社の直近事業年度の収入・売上が10億円以下であること。

  商用目的には、事業での利用、製品・サービスの開発や提供、**組織内部での利用**が含まれます（第1条第10号）。
- **第三者への提供**：Paper Grammar Tutorをモデルとあわせて第三者へ提供する場合（同梱、ダウンロード、ネットワーク経由など）は、第4条第1項の条件があります。ライセンスのコピーの提供、「Built with PLaMo」の表示などです。
  - 本プロジェクトはソースコードを公開しているため、第4条第2項の「エンドユーザー限定提供」の特例にはあたりません（同項第4号）。この特例を前提にしないでください。
- **翻訳結果の公表**（第5条第1項・第2項）：PLaMo 3 Translateは、入力の翻訳だけを行う「変換モデル」です（第1条第6号）。
  - その訳は、PLaMoの生成物である旨を示さずに公表できます。
  - ただし、訳を書籍・論文その他の独立した長文の公表物の全部または実質的な部分として公表する場合は、奥付・謝辞・末尾などに、PLaMoを翻訳に利用した旨を明示する必要があります。
- **学習への利用**（第5条第3項・第4項）：
  - 翻訳結果を使って学習したモデルは派生モデルとなり、PLaMo Community Licenseの条件の下でのみ利用・配布・商業化できます。
  - 翻訳結果（それを含むデータセット）を、学習目的で、または学習に使える形で第三者に提供・公開する場合は、そのデータで学習したモデルにこのライセンスが適用されることを、受け手が分かる方法で表示する必要があります。
- **重要な判断での利用**：法律・医療・金融・人物評価などの重要な判断で、翻訳結果を唯一の根拠にしてはいけません（第7条第2項）。翻訳結果は保証なしで提供されます（第7条第1項）。

評価用データ（`develop`ブランチの`benchmark/phase7-eval/results/`）の一部には、PLaMoの翻訳結果が含まれます。該当ファイルとその扱いは、同ディレクトリの`PLAMO-OUTPUT-NOTICE.md`に記載しています。
