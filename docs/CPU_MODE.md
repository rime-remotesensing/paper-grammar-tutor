# CPU モード

GPU を使わずに、すべての処理を Docker の CPU で実行するモードです。GPU を持たない Windows・Linux・macOS で使うためのもので、GPU モードはこれまでどおり残っています。モデル、重み、量子化、プロンプト、推論設定は GPU モードと同じで、機能も同じです。処理時間は長くなります。OCR、数式認識、構文解析、PLaMo の参考訳は、検証した入力で GPU モードと同じ結果になりました。Qwen が生成する語彙の意味や解説の文言は、GPU モードでも解析のたびに変わることがあり、CPU モードとの間でも同じ程度の違いが出ます（「[解析結果の比較](#解析結果の比較)」）。

| 処理 | CPU モードの実行環境 |
| --- | --- |
| Web、PyMuPDF layout | Docker（CPU）。GPU モードと同じ |
| PaddleOCR（PP-OCRv6 medium）、数式認識（PP-FormulaNet_plus-M） | Docker、PaddlePaddle 3.2.2 の CPU 版（oneDNN） |
| Stanza | Docker（CPU）。GPU モードと同じ |
| Qwen2.5:7b-instruct | Docker の Ollama 0.32.9、CPU |
| PLaMo 3 Translate 2B Q4_K_M | Docker の Ollama 0.40.21、CPU。GPU モードと同じ |

macOS でも、ネイティブの Ollama や OCR は使いません。CUDA、Metal、Core ML などの GPU ランタイムには依存しません。

## 対応する OS と CPU

CPU モードは、Docker の Linux コンテナとして動きます。x86-64 の環境では `linux/amd64`、ARM64 の環境では `linux/arm64` のイメージを使います。使うベースイメージ（`python:3.12.3-slim-bookworm`、`node:24.19.0-alpine`、`nginx:1.29.1-alpine`、`ollama/ollama:0.32.9`、`ollama/ollama:0.40.21`）と、PaddlePaddle 3.2.2 の CPU 版は、どちらのアーキテクチャにも配布されています。

| OS | CPU | Docker | 起動スクリプト | 検証の状況 |
| --- | --- | --- | --- | --- |
| Windows 10 / 11 | x86-64 | Docker Desktop（WSL2 backend） | `scripts\*.ps1 -CPU` | 検証済み（Ryzen 7 9700X、GPU をコンテナに渡さない状態） |
| Linux | x86-64 | Docker Engine と Docker Compose v2 | `scripts/*.sh --cpu` | 実機では未検証。同じ `linux/amd64` イメージを Windows の Docker（WSL2）で検証 |
| Linux | ARM64 | Docker Engine と Docker Compose v2 | `scripts/*.sh --cpu` | 実機では未検証。x86-64 の PC のエミュレーションで、行の OCR、数式 1 件、Qwen の短い生成が x86-64 と同じ出力になることを確認 |
| macOS | Apple Silicon | Docker Desktop | `scripts/*.sh --cpu` | 実機では未検証。Linux ARM64 と同じイメージ |
| macOS | Intel | Docker Desktop | `scripts/*.sh --cpu` | 実機では未検証。Linux x86-64 と同じイメージ |
| Windows 11 | ARM64 | Docker Desktop for Windows on Arm（WSL2） | `scripts\*.ps1 -CPU` | 実機では未検証。Linux ARM64 と同じイメージで動く見込み |

ARM64 のエミュレーションでの確認の内容は、`develop` ブランチの `benchmark/cpu-mode-eval/README.md` にあります。ARM64 の実機での処理時間は測っていません。

macOS では、`start.sh` は CPU モードだけを起動します（`--cpu` は省略できます）。Apple Silicon の GPU を使う開発版は、これまでどおり `scripts/macos.sh` です（[macOS対応](MACOS.md)）。どちらか一方だけを起動してください。他方が動いている場合は、起動スクリプトが止めるよう案内して終了します。

## 必要なメモリと容量

- Docker に割り当てるメモリ：16 GB 以上を推奨します。Windows 版の検証では、すべてのモデルを読み込んで数式を含む文を解析したとき、コンテナの合計の最大が 13.1 GiB でした（Qwen 5.7、PaddleOCR 2.8、Stanza 2.4、PLaMo 2.2 GiB）。Docker Desktop では Settings の Resources（WSL2 backend では `.wslconfig`）で設定します。
- CPU：コア数が多いほど速くなります。検証機は 8 コア 16 スレッドです。
- 容量：GPU モードとモデルのボリュームを共有するため、モデルは取得し直しません。CPU 用の OCR イメージ（約 2 GB）と Web イメージが追加されます。

## 起動・停止・状態確認

Windows（PowerShell）：

```powershell
.\scripts\start.ps1 -CPU
.\scripts\status.ps1
.\scripts\stop.ps1
.\scripts\start.ps1 -CPU -Rebuild                      # 更新を反映
.\scripts\start.ps1 -CPU -Rebuild -Service paddle-ocr  # 1 つのサービスだけ作り直す
```

Linux・macOS（bash）：

```bash
./scripts/start.sh --cpu
./scripts/status.sh
./scripts/stop.sh
./scripts/start.sh --cpu --rebuild
```

- 毎回の指定を省くには、`.env` に `PGT_COMPUTE_MODE=cpu` と書きます。指定の優先順は、オプション（`-CPU` / `-GPU`、`--cpu` / `--gpu`）、`PGT_COMPUTE_MODE`、既定の GPU の順です。
- `status` と `stop` は、動いているコンテナからモードを判定するため、オプションは不要です。`status` は実行モードと、Ollama の各モデルが CPU と GPU のどちらに載っているか（`ollama ps` の PROCESSOR 列）を表示します。
- 起動中のモードと違うモードでは起動しません。モードを切り替えるときは、いったん `stop` を実行してから、別のモードで `start` を実行します。モデルとボリュームは両方のモードで共有するため、切り替えても取得し直しません。
- GPU モードで GPU を使えない場合、自動では CPU モードに切り替えません。起動スクリプトとアプリがエラーを表示します。CPU モードを使う場合は、利用者が `-CPU` / `--cpu` を指定してください。
- PLaMo 3 Translate の取得とライセンスへの同意は GPU モードと同じです（`-AcceptPlamoLicense` / `--accept-plamo-license`）。PLaMo がない場合や一時的に使えない場合に Qwen の訳へ切り替わる動作も同じです。

## 仕組み

CPU モードは `compose.yaml` に `compose.cpu.yaml` を重ねて起動します。

- PaddleOCR と Qwen の GPU の予約（`deploy.resources.reservations.devices`）を外します。Ollama には GPU を見せない設定（`NVIDIA_VISIBLE_DEVICES=void`、`CUDA_VISIBLE_DEVICES=-1`、`OLLAMA_VULKAN=false`）を加えます。
- PaddleOCR は、同じ Dockerfile の CPU 用の段（`PGT_COMPUTE=cpu`、`python:3.12.3-slim-bookworm` と PaddlePaddle 3.2.2 の CPU 版）からイメージを作り、`device=cpu` で推論します。OCR と数式のモデルと設定は GPU モードと同じです。
- Web は `VITE_PGT_COMPUTE_MODE=cpu` でビルドし、CPU モードの OCR サービスであること（`device` が `cpu`、`modelLoaded` が `true`）を確認します。GPU の有無を表す `gpuAvailable` は実際の値（`false`）のままです。
- CPU モードのイメージは `paper-grammar-tutor-web:cpu`、`paper-grammar-tutor-paddle-ocr:cpu` という別のタグで作るため、GPU モードのイメージを上書きしません。各コンテナには `app.paper-grammar-tutor.compute=cpu` のラベルが付き、スクリプトはこれでモードを判定します。

### 待ち時間

CPU では推論に時間がかかるため、CPU モードでだけ、待ち時間の上限を長くしています。GPU モードの値は変えていません。

| 処理 | GPU モード | CPU モード |
| --- | --- | --- |
| Qwen の生成 | 120 秒 | 600 秒 |
| 文字の OCR（画面から） | 10 秒 | 120 秒 |
| 行の OCR | 10 秒 | 60 秒 |
| PyMuPDF からの OCR | 10 秒 | 60 秒（`PGT_CPU_PADDLE_OCR_TIMEOUT_S`） |
| 数式を含む選択の復元 | 180 秒 | 900 秒（サービス側 600 秒、`PGT_CPU_FORMULA_TIMEOUT_S`） |
| PyMuPDF の選択復元 | 5 秒 | 60 秒 |
| 構文解析（Stanza） | 15 秒 | 60 秒 |
| 翻訳（PLaMo） | 30 秒 | 120 秒 |

PaddleOCR の CPU スレッド数は、既定では PaddlePaddle の自動設定です。ほかの処理と CPU を分け合いたい場合は、`.env` の `PGT_CPU_PADDLE_THREADS` で指定できます。

## 処理時間の目安

Windows 版の検証機（Ryzen 7 9700X、8 コア 16 スレッド、Docker に 30 GB）で、同じ入力を GPU モード（RTX 4070 Ti SUPER）と比べた値です。

| 処理 | GPU モード | CPU モード |
| --- | --- | --- |
| 1 文の解析がすべて終わるまで（10 文、2 文目以降） | 3.9〜9.9 秒 | 50〜122 秒 |
| 構文解析（Stanza） | 0.2〜0.4 秒 | 0.2〜0.4 秒 |
| 起動後の最初の 1 文（モデルの読み込みを含む） | 約 18 秒 | 約 145 秒 |
| ページの OCR（5 ページ） | 0.1〜1.1 秒 | 1.0〜6.1 秒 |
| 行の OCR | 約 0.05 秒 | 約 0.2 秒 |
| 数式 1 つの LaTeX 認識（中央値 / 最大） | 0.27 秒 / 3.4 秒 | 2.2 秒 / 24.8 秒 |
| 数式 52 個の LaTeX 認識（合計） | 25 秒 | 185 秒 |
| 画面から OCR で読み直す | 0.3〜1.2 秒 | 0.9〜6.7 秒 |

語彙・表現・読み方の生成（Qwen）が最も時間のかかる部分です。基本の骨格と Structure Tree は、CPU モードでも GPU モードと同じくすぐに表示されます。

## 解析結果の比較

同じ入力に対して、CPU モードと GPU モードの結果を比べました（詳細は `develop` ブランチの `benchmark/cpu-mode-eval/README.md`）。Qwen の生成には揺れがあるため、解析の品質が GPU モードと完全に同じであることを示すものではありません。

- OCR：5 ページの行と単語の文字列、行画像の OCR、52 個の数式の LaTeX がすべて一致しました。文字の枠の位置の差は 4 px 以内です。
- PDF からの英文選択、欠落文字の補完、OCR による読み直し：通常表示と Floating Analysis のどちらも、すべての出力が一致しました。
- 構文解析（基本の骨格と Structure Tree）、参考訳（PLaMo）、読み方の対象：10 文すべてで一致しました。
- 語彙：取り上げる語は 10 文すべてで一致しました。Qwen の生成した意味の文言は、66 語中 57 語が一致し、残りは言い換え（「船内」と「船上」など）でした。同じ GPU モードで 2 回解析した場合も 66 語中 59 語の一致で、同程度の揺れです。
- 表現・語法と読み方の解説：Qwen の文言は、GPU モードで同じ文を 2 回解析しても毎回変わります。CPU モードとの違いも、この揺れと同程度でした。
- Structure Tree の数式の表示、通常表示と Floating Analysis の表示も一致しました。

## 既知の制約

- 処理時間が GPU モードの数倍から十数倍かかります。特に Qwen による語彙・表現・読み方の生成と、数式の多い選択の LaTeX 認識に時間がかかります。
- 解析を複数同時に行うと、CPU を分け合うため、それぞれが遅くなります。
- Docker に割り当てるメモリが 16 GB より少ないと、モデルを読み込めないことがあります。
- PaddlePaddle 3.3 系の CPU 版は、oneDNN を使うと OCR が失敗するため使いません。3.2.2 を使います（PyPI から取得。PyPI には 3.3 系の linux/arm64 版はありませんが、PaddlePaddle 公式の CPU 用パッケージインデックスには 3.3.1 の linux/arm64 版があります）。
- Linux と macOS の実機、Windows の ARM64 の実機では検証していません。
