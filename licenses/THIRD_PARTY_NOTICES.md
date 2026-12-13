# Third-Party Notices

Paper Grammar Tutor 独自のコードは [`AGPL-3.0-only`](../LICENSE) で公開しています。本書に挙げる第三者のソフトウェア、アセット、学習済みモデルは AGPL へ再ライセンスされるものではなく、それぞれのライセンスと利用条件に従います。ソフトウェアのライセンスは、学習済みモデルには自動的には適用されません。モデルにはモデルごとの条件があります。

本書は、配布方法ごとに次の区分で記載します。

1. [リポジトリに同梱する第三者アセット](#1-リポジトリに同梱する第三者アセット)：本リポジトリが再配布するもの。必要な著作権表示とライセンス原文を同梱しています。
2. [Docker ビルド時に取得するソフトウェア](#2-docker-ビルド時に取得するソフトウェア)：利用者のコンピューターで `docker compose build` が公式配布元から取得し、イメージに組み込むもの。
3. [初回起動時に取得するモデル](#3-初回起動時に取得するモデル)
4. [利用者が任意に追加するモデル](#4-利用者が任意に追加するモデル)
5. [評価用データ（`develop` ブランチ）](#5-評価用データdevelop-ブランチ)

2〜4 は本リポジトリに含まれず、本プロジェクトは再配布しません。主要なものを参考として記載します。ビルドしたイメージやモデルを第三者へ配布する場合は、配布する人が各ライセンスの条件（著作権表示、ライセンス原文の添付など）を満たす必要があります。

バージョンは、本リポジトリで固定している版（`web/package-lock.json`、`services/*/requirements*.txt`、`docker/*/Dockerfile`、`compose.yaml`）です。ライセンスは、固定した版の配布物に含まれるメタデータまたは公式配布元で確認しました（2026年12月9日）。

## 1. リポジトリに同梱する第三者アセット

### PDF.js WebAssembly assets

- Component: PDF.js（`pdfjs-dist` 6.2.108）、Mozilla Foundation
- Upstream: <https://github.com/mozilla/pdf.js/tree/v6.2.108>
- Package: <https://www.npmjs.com/package/pdfjs-dist/v/6.2.108>
- License: Apache License 2.0。JBIG2、OpenJPEG、QCMS、QuickJS の組み込み部分には、以下の個別ライセンスも適用されます。
- Included files: `jbig2.wasm`, `jbig2_nowasm_fallback.js`, `openjpeg.wasm`, `openjpeg_nowasm_fallback.js`, `qcms_bg.wasm`, `quickjs-eval.js`, `quickjs-eval.wasm`
- Repository location: `web/public/pdfjs/wasm/`
- License location: `web/public/pdfjs/wasm/licenses/`

`web/public/pdfjs/wasm/` の実行アセットは、lockfile で固定された `pdfjs-dist` 6.2.108 の対応ファイルと同一です。上流パッケージのライセンスファイルは改変せず保存しています。

Individual notices:

- PDF.js: Apache-2.0, `LICENSE_PDFJS`
- PDFium JBIG2: BSD-3-Clause; Copyright 2014 The PDFium Authors, `LICENSE_JBIG2`
- Mozilla PDF.js JBIG2 integration: Apache-2.0; Copyright 2026 Mozilla Foundation, `LICENSE_PDFJS_JBIG2`
- OpenJPEG: BSD-2-Clause and the copyright notices listed in `LICENSE_OPENJPEG`
- Mozilla PDF.js OpenJPEG integration: BSD-2-Clause; Copyright (c) 2024 Mozilla Foundation, `LICENSE_PDFJS_OPENJPEG`
- qcms: MIT; Copyright (C) 2009-2024 Mozilla Corporation and Copyright (C) 1998-2007 Marti Maria, `LICENSE_QCMS`
- Mozilla PDF.js QCMS integration: BSD-2-Clause; Copyright (c) 2025 Mozilla Foundation, `LICENSE_PDFJS_QCMS`
- QuickJS engine: MIT; Copyright (c) 2017-2021 Fabrice Bellard and Charlie Gordon, `LICENSE_QUICKJS`
- PDF.js QuickJS build/integration: MIT; Copyright (c) 2026 Mozilla Foundation, `LICENSE_PDFJS_QUICKJS`

### KaTeX と SCOWL のライセンス原文

web の本番ビルドに組み込まれる KaTeX と SCOWL の単語リストについて、表示が必要な著作権表示と許諾表示を `licenses/` に保存しています（内容は [2. の web](#web) を参照）。

- `licenses/katex-LICENSE`：KaTeX 0.19.1 の `LICENSE`（MIT）。パッケージの原文と同一です。
- `licenses/wordlist-english-Copyright`：`wordlist-english` 1.2.1 に含まれる SCOWL の `Copyright`。パッケージの原文と同一です。

### デモ用論文のフォント

README と文書のスクリーンショットに使うデモ用の架空の論文（`docs/demo/demo-paper.html`、`docs/demo/demo-paper.pdf`）は、次のオープンフォントだけで組版しています。フォントファイルは `docs/demo/fonts/` に同梱し、`demo-paper.pdf` にはそのサブセットが埋め込まれています。アプリケーション本体の画面では使用していません。

| Font | Version | Upstream（取得したファイル） | License | Copyright |
| --- | --- | --- | --- | --- |
| STIX Two Text（Regular、Italic）、STIX Two Math | 2.13 b171 | <https://github.com/stipub/stixfonts/tree/v2.13b171>（`fonts/static_ttf_woff2/`） | SIL Open Font License 1.1（`licenses/STIXTwo-OFL.txt`） | Copyright 2001-2021 The STIX Fonts Project Authors, with Reserved Font Name "TM Math". STIX Fonts™ is a trademark of The Institute of Electrical and Electronics Engineers, Inc. |
| Noto Sans（Regular、Bold） | 2.015 | <https://github.com/notofonts/latin-greek-cyrillic/releases/tag/NotoSans-v2.015>（`NotoSans/unhinted/ttf/`） | SIL Open Font License 1.1（`licenses/NotoSans-OFL.txt`） | Copyright 2022 The Noto Project Authors |

ライセンス原文は、各配布元の `OFL.txt` を改変せず保存しています。フォントファイルは配布元のものを改変せず同梱しています。

### PLaMo Community License の原文

- `licenses/plamo/LICENSE-ja.txt`、`licenses/plamo/LICENSE-en.txt`：PFN 公式リポジトリの原文を改変せず保存しています。モデルそのものは同梱していません（[4.](#4-利用者が任意に追加するモデル)）。

## 2. Docker ビルド時に取得するソフトウェア

### web

本番ビルド（`node:24.19.0-alpine` の上で `npm ci` と `npm run build`）の成果物を、`nginx:1.29.1-alpine` で配信します。成果物に組み込まれる npm パッケージは次のとおりです。

| Component | Version | License | Copyright / Note |
| --- | --- | --- | --- |
| React, React DOM | 19.2.8 | MIT | Meta Platforms, Inc. and affiliates |
| PDF.js（`pdfjs-dist`） | 6.2.108 | Apache-2.0 | 上記 1. の個別ライセンスも参照 |
| KaTeX（JavaScript、CSS、フォント） | 0.19.1 | MIT | Copyright (c) 2013-2020 Khan Academy and other contributors。フォントの元リポジトリ（KaTeX/katex-fonts）も MIT（Copyright (c) 2018 Khan Academy） |
| `wordlist-english`（SCOWL 由来の単語リスト） | 1.2.1 | MIT（パッケージ）、単語リストは SCOWL の許諾条件 | 上流：<https://github.com/jacksonrayhamilton/wordlist-english>、<http://wordlist.aspell.net/>。SCOWL の著作権表示と許諾表示（`licenses/wordlist-english-Copyright`）の保持が条件です |
| zod | 4.4.3 | MIT | Copyright (c) 2025 Colin McDonnell |

ビルドにだけ使い、成果物に含まれないもの：Vite 8.2.1（MIT）、`@vitejs/plugin-react` 6.0.5（MIT）、TypeScript 6.0.3（Apache-2.0）。テストと lint：Vitest 4.1.10（MIT）、oxlint 1.77.0（MIT）。

| Base image | License（確認した内容） |
| --- | --- |
| `node:24.19.0-alpine`（ビルドのみ） | Node.js：MIT と同等の許諾文（Copyright Node.js contributors。<https://github.com/nodejs/node/blob/v24.19.0/LICENSE>）。同梱の第三者部品はそのファイルに列挙されています |
| `nginx:1.29.1-alpine` | nginx：2条項 BSD 形式の許諾文（Copyright (C) 2002-2021 Igor Sysoev、Copyright (C) 2011-2026 Nginx, Inc.。<https://nginx.org/LICENSE>）。Alpine Linux 3.22 のパッケージはそれぞれのライセンス |

### pymupdf-layout

`python:3.12.3-slim-bookworm`（Python：PSF License。原文はイメージの `/usr/local/lib/python3.12/LICENSE.txt`。Debian 12 のパッケージはそれぞれのライセンス）の上に次をインストールします。

| Component | Version | License |
| --- | --- | --- |
| PyMuPDF（Artifex） | 1.28.2 | GNU AGPL v3 または Artifex の商用ライセンス（デュアルライセンス）。本プロジェクトは AGPL を選択しています |
| FastAPI | 0.141.1 | MIT |
| Uvicorn | 0.52.3 | BSD-3-Clause |
| python-multipart | 0.0.32 | Apache-2.0 |
| HTTPX | 0.28.1 | BSD-3-Clause |

### paddle-ocr

`paddlepaddle/paddle:3.3.1-gpu-cuda12.9-cudnn9.9`（PaddlePaddle、Apache-2.0）の上に次をインストールします。

| Component | Version | License |
| --- | --- | --- |
| PaddlePaddle（GPU） | 3.3.1 | Apache-2.0 |
| PaddleOCR | 3.7.0 | Apache-2.0 |
| PaddleX | 3.7.2 | Apache-2.0 |
| OpenCV（`opencv-contrib-python`） | 4.10.0.84 | Apache-2.0 |
| NumPy | 2.2.6 | BSD |
| tokenizers, ftfy, safetensors, huggingface_hub | 固定版（`requirements*.txt`） | Apache-2.0 |
| FastAPI / Uvicorn / python-multipart / HTTPX | 0.141.1 / 0.52.1 / 0.32 / 0.28.1 | MIT / BSD-3-Clause / Apache-2.0 / BSD-3-Clause |

このベースイメージには NVIDIA の CUDA 12.9 と cuDNN 9.9 が含まれ、**NVIDIA Deep Learning Container License**（イメージの `/NGC-DL-CONTAINER-LICENSE`）が適用されます。成人であること（未成年は親権者等の同意）などの条件を含む、利用者と NVIDIA の間の契約です。イメージを取得・利用する前に確認してください。

CPUモード（`compose.cpu.yaml`）のイメージは、CUDA のベースイメージを使わず、`python:3.12.3-slim-bookworm`（Debian の `libgl1`、`libglib2.0-0`、`libgomp1` を追加）の上に PyPI の **PaddlePaddle（CPU 版）**（Apache-2.0）を入れ、その上に上の表の PaddleOCR 以下を同じ版で入れます。PaddlePaddle（CPU 版）は linux/amd64 と linux/arm64 のどちらも 3.2.2 です（3.3 系の CPU 版は oneDNN で OCR が失敗するため。なお、PyPI には 3.3 系の linux/arm64 版はありませんが、PaddlePaddle 公式の CPU 用パッケージインデックスには 3.3.1 の linux/arm64 版があります）。NumPy 2.2.6 と Pillow 12.1.0 は GPU 用イメージと同じ版に固定します。NVIDIA Deep Learning Container License の対象となるイメージは使いません。

### stanza-syntax

`python:3.12.3-slim-bookworm` の上に次をインストールし、ビルド時に Stanza の英語モデルを取得してイメージに組み込みます。

| Component | Version | License |
| --- | --- | --- |
| Stanza（Stanford NLP Group） | 1.14.0 | Apache-2.0（Copyright 2019 The Board of Trustees of The Leland Stanford Junior University） |
| PyTorch（CPU） | 2.15.0+cpu | メタデータ：Apache-2.0 AND Apache-2.0 WITH LLVM-exception AND BSD-2-Clause AND BSD-3-Clause AND BSL-1.0 AND ISC AND MIT AND Zlib |
| Transformers | 5.26.0 | Apache-2.0 |
| tokenizers, safetensors, huggingface_hub | 0.23.3, 0.8.0, 2.6.0 | Apache-2.0 |
| FastAPI / Uvicorn / HTTPX | 0.141.1 / 0.52.3 / 0.28.1 | MIT / BSD-3-Clause / BSD-3-Clause |

ビルド時に取得するモデル：

| Model | Source | License / Terms |
| --- | --- | --- |
| Stanza 英語モデル（`default` と `combined_electra-large`。tokenize、pos、lemma、depparse） | <https://huggingface.co/stanfordnlp/stanza-en>（v1.14.0） | Hugging Face のライセンス表示は apache-2.0。ただし英語の lemmatizer の辞書には **SPECIALIST Lexicon**（米国 National Library of Medicine の SPECIALIST NLP Tools）のデータが含まれ、その利用条件が適用されます（下記） |
| ELECTRA-large（`google/electra-large-discriminator`） | <https://huggingface.co/google/electra-large-discriminator> | apache-2.0 |

**SPECIALIST Lexicon**

- Stanza の説明（<https://stanfordnlp.github.io/stanza/combined_models.html#specialist-lexicon>）：英語の combined モデルの lemmatizer の辞書は、SPECIALIST Lexicon の 2026 年版の活用表（`inflVars.data`）から作られています。Stanza による加工の内容も同じページに説明されています。
- SPECIALIST Lexicon 2026 年版：<https://lhncbc.nlm.nih.gov/LSG/Projects/lexicon/current/web/release/2026.html>
- SPECIALIST NLP Tools の利用条件（<https://www.lhncbc.nlm.nih.gov/LSG/Projects/lexicon/current/web/termsAndConditions.html>）：公表物や配布物では、ツールの出典を SPECIALIST NLP Tools としてリリース番号と日付とともに示すこと、改変を加えた場合はその内容を示すこと、配布物の文書に条件の一覧を含めること、NIH・NLM の名称を推奨や宣伝に使わないこと、無保証であることなどが定められています。商用利用を明示的に禁止する条項はありません。
- 本リポジトリはこのモデルを同梱しません。ビルドしたイメージを第三者に配布する場合は、上記の条件に従って表示してください。本書の時点で、Stanza 1.14.0 の英語モデルに含まれる辞書の厳密なリリース日は確認していません。また、上記に記載のない条件については、利用条件の原文を確認してください。

**学習データ**

Stanza の英語モデルは、Universal Dependencies の treebank などで学習されています。主な学習データのライセンスは次のとおりです（各 treebank の公式ページによる）。

| Treebank | License | Source |
| --- | --- | --- |
| UD English EWT | CC BY-SA 4.0 | <https://universaldependencies.org/treebanks/en_ewt/> |
| UD English GUM | CC BY-NC-SA 4.0 | <https://universaldependencies.org/treebanks/en_gum/> |
| UD English GUMReddit | アノテーションは CC BY 4.0。原文は別途取得 | <https://universaldependencies.org/treebanks/en_gumreddit/> |

学習データのライセンスと学習済みモデルのライセンスは別のものです。学習データの条件が学習済みモデルにどう及ぶかについて、Stanza の公式ページに記載はなく、本書では判断しません。商用で利用する場合は、各配布元の条件を確認してください。

### ollama / ollama-translate

| Component | Version | License |
| --- | --- | --- |
| Ollama（Qwen 用） | 0.32.9（`ollama/ollama:0.32.9`） | MIT（Copyright (c) Ollama。<https://github.com/ollama/ollama/blob/main/LICENSE>） |
| Ollama（翻訳用） | 0.40.21（`ollama/ollama:0.40.21`） | 同上 |

Ollama のイメージに含まれる推論エンジン（llama.cpp など）や GPU ライブラリのライセンスは、各イメージと Ollama の配布物を参照してください。

## 3. 初回起動時に取得するモデル

起動スクリプト（`.\scripts\start.ps1` または `./scripts/start.sh`）が公式配布元から取得し、Docker ボリュームに保存します。

| Model | 用途 | Source | License |
| --- | --- | --- | --- |
| Qwen2.5 7B Instruct（`qwen2.5:7b-instruct`） | 語彙・表現・読み方の解説 | Ollama library（Qwen） | Apache License 2.0（Ollama のモデル情報に同梱。<https://huggingface.co/Qwen/Qwen2.5-7B-Instruct>） |
| PP-OCRv6_medium_det / PP-OCRv6_medium_rec | OCR による読み直し | PaddleX（<https://huggingface.co/PaddlePaddle/PP-OCRv6_medium_det>、`_rec`） | apache-2.0（モデルに付属の README） |
| PP-FormulaNet_plus-M | 数式の LaTeX 認識 | PaddleX（<https://huggingface.co/PaddlePaddle/PP-FormulaNet_plus-M>） | apache-2.0（モデルに付属の README） |

## 4. 利用者が任意に追加するモデル

### PLaMo 3 Translate（Built with PLaMo）

- Component: PLaMo 3 Translate 2B（GGUF Q4_K_M）、株式会社Preferred Networks
- Official distribution: <https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF>
- License: PLaMo Community License（2026年11月17日改定版）。AGPL-3.0-only ではありません。
- License texts: `licenses/plamo/LICENSE-ja.txt`、`licenses/plamo/LICENSE-en.txt`（PFN 公式リポジトリの原文を改変せず保存）。出典と取得日、利用条件の要約は [`licenses/plamo/README.md`](plamo/README.md) にあります。
- Model weights: このリポジトリにも Docker イメージにも含めず、再配布しません。利用者がライセンスに同意したうえで（`.\scripts\start.ps1 -AcceptPlamoLicense`、`./scripts/start.sh --accept-plamo-license` または `PGT_PLAMO_LICENSE=accept`）、公式配布元から取得します。
- Runtime: 翻訳用の Ollama（`ollama/ollama:0.40.21`、CPU）で実行します。

### 画面で選ぶ他の Ollama モデル

画面の「モデル」欄では、Ollama に追加した他のモデルも選べます。そのモデルには、それぞれの配布元のライセンスが適用されます。

## 5. 評価用データ（`develop` ブランチ）

`develop` ブランチの `benchmark/` は、本プロジェクトが作成した評価コードと記録です。

- 評価記録の一部には PLaMo 3 Translate の生成物（翻訳結果）が含まれます。これらで学習したモデルには PLaMo Community License が適用されます（同ライセンス第5条）。該当ファイルは `benchmark/phase7-eval/results/PLAMO-OUTPUT-NOTICE.md` に記載しています。
- 評価に使う論文 PDF と Universal Dependencies の treebank は Git に含めず、`benchmark/local-data/` に各自で置きます。treebank のライセンスは次のとおりです（各 treebank の公式ページによる）。

  | Treebank | License | Source |
  | --- | --- | --- |
  | UD English EWT | CC BY-SA 4.0 | <https://universaldependencies.org/treebanks/en_ewt/> |
  | UD English GUM | CC BY-NC-SA 4.0 | <https://universaldependencies.org/treebanks/en_gum/> |
  | UD English GUMReddit | アノテーションは CC BY 4.0。原文は別途取得 | <https://universaldependencies.org/treebanks/en_gumreddit/> |

  論文 PDF の条件は各出版元で確認してください。
- 実在する論文の本文（評価用の英文、その解析結果や翻訳を含む評価記録、論文 PDF に対する回帰テスト）は Git に含めず、`benchmark/local-data/` に置きます。Git に含める評価ケースとテストの英文は、本プロジェクトが作成したものです。
