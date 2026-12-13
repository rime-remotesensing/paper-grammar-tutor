# CPU モードの評価

CPU モード（`compose.cpu.yaml`、[docs/CPU_MODE.md](../../docs/CPU_MODE.md)）が GPU モードと同じ結果を出すか、どれだけ遅く、どれだけメモリを使うかの評価です。集計結果は [`results/summary-2026-12-13.json`](results/summary-2026-12-13.json) にあります。英文はすべて本プロジェクトが作成したもの（デモ用の架空の論文と評価用の文）で、実在する論文の本文は含みません。

## 環境

- Windows 11、Docker Desktop（WSL2）、Docker に 30 GB、AMD Ryzen 7 9700X（8 コア 16 スレッド）
- GPU モード：製品の構成（RTX 4070 Ti SUPER 16 GB）
- CPU モード：製品から分けた Compose プロジェクト `pgt-cputest`（別のポートと、製品のボリュームを複製したモデルのボリューム）。コンテナに GPU を渡していません（`DeviceRequests` が空）。Ollama のログで `inference compute id=cpu`、`ollama ps` で Qwen と PLaMo が `100% CPU` であることを確認しました。

CPU モードの構成を別のポートで動かすため、Node.js の評価スクリプトは `--import ./benchmark/cpu-mode-eval/port-map.ts`（`PGT_PORT_MAP` に従って `fetch` の接続先のポートを置き換える）を付けて実行し、ブラウザの評価は `netproxy.py` を中継に使います（`PGT_E2E_PROXY`）。画面は `localhost:5173` のまま、CPU モードの各サービスに接続されます。CPU では処理に時間がかかるため、ブラウザの評価の待ち時間を `PGT_E2E_WAIT_SCALE` で延ばします。

## 評価と結果

| 評価 | スクリプト | 結果 |
| --- | --- | --- |
| 学習支援の解析（10 文） | `safety-eval/learning-run.ts --cases cpu-mode-eval/learning-cases.json`、`compare-learning.ts` | 骨格、Structure Tree、PLaMo の参考訳、読み方の対象は 10 文すべてで一致。語彙の語は一致（Jaccard 1.0）、意味の文言は 66 語中 57 語が一致（GPU 同士では 59 語） |
| OCR と数式認識 | `py/ocr_parity.py` | 5 ページの行と単語（300 行、3,496 語）、行画像、数式 52 個の LaTeX がすべて一致。枠の差は 4 px 以内、確信度の差は 0.0056 以内 |
| 欠落文字の補完（サービス） | `py/missing_glyph_pdf.py`、`py/recovery_probe.py` | 欠落させた「=」3 個を、どちらのモードでもすべて補完 |
| PDF からの英文選択（通常表示と Floating Analysis） | `phase6-eval/pdf-select.ts`、`pdf-scenarios.json` | 20 件の出力がすべて一致 |
| OCR による読み直し | `ocr-e2e.ts`、`ocr-scenarios.json` | 5 件の候補と警告がすべて一致 |
| 画面の語彙・参考訳・表現・読み方（通常表示と Floating Analysis） | `phase7-eval/learning-check.ts` | 参考訳は 5 件すべて一致（PLaMo）。Qwen の文言は GPU 同士でも毎回変わり（表現・読み方の一致 0/5）、CPU との差も同程度。LaTeX の生の表示、中国語の混入はなし |
| Structure Tree の数式表示 | `phase6-eval/tree-math-check.ts` | GPU と完全に一致 |
| 翻訳の切り替え | `phase7-eval/fallback-retry-check.ts` | 翻訳用 Ollama を止めると Qwen の訳に切り替えて表示し、再開後の同じ文は PLaMo で訳し直した |
| GPU モードへの影響 | `py/ocr_parity.py`（製品の OCR と、変更後のコードの GPU モード） | 出力が完全に一致（枠と確信度の差 0）、処理時間も同じ |

### 処理時間

| 処理 | GPU モード | CPU モード |
| --- | --- | --- |
| 1 文の解析がすべて終わるまで（起動後の最初の 1 文） | 17.8 秒 | 144.5 秒 |
| 同（2 文目以降、9 文） | 3.9〜9.9 秒 | 49.9〜122.1 秒 |
| 画面で語彙が表示されるまで（5 文） | 6.5〜15.6 秒 | 57〜159 秒 |
| ページの OCR | 0.12〜1.1 秒 | 1.0〜6.1 秒 |
| 数式 1 つ（中央値 / 最大） | 0.27 / 3.4 秒 | 2.2 / 24.8 秒 |
| 数式 52 個 | 25 秒 | 185 秒 |
| OCR による読み直し | 0.3〜1.2 秒 | 0.9〜6.7 秒 |

### メモリ

すべてのモデルを読み込み、数式を含む文を解析したときのコンテナの合計の最大は 13.1 GiB でした（Qwen 5.7、PaddleOCR 2.8、Stanza 2.4、PLaMo 2.2、PyMuPDF 0.1 GiB）。Docker には 16 GB 以上の割り当てを推奨します。

## ARM64

Linux ARM64、macOS（Apple Silicon）、Windows on Arm の CPU モードは `linux/arm64` のイメージを使います。**ARM64 の実機では検証していません。** この PC の Docker で、QEMU によるエミュレーションを使って次を確認しました（summary の `arm64Emulation`）。エミュレーションの処理時間は、ARM64 の実機の性能を表しません。

- PaddleOCR の CPU 用イメージを `linux/arm64` でビルドできた（PaddlePaddle 3.2.2）。行画像の OCR の文字列と、数式の LaTeX は `linux/amd64` と一致（確信度の差 2×10⁻⁷）。ページ全体の OCR は、エミュレーションでは 600 秒を超えたため比べていません。
- Ollama 0.32.9 の `linux/arm64` で、Qwen2.5:7b-instruct が CPU（`100% CPU`）で動き、短い生成（temperature 0）の出力が `linux/amd64` と一致。
- Stanza（イメージのビルドと解析）、PyMuPDF と Web（イメージのビルド）、PLaMo（Ollama 0.40.21 の応答）は、macOS 対応の作業での `linux/arm64` の確認を参照しています。
