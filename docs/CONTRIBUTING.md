# 開発への参加

## リポジトリの構成

| パス | 内容 |
| --- | --- |
| `web/` | 画面（React と TypeScript）。ソース（`src/`）、静的アセット（`public/`）、単体テスト（`tests/`）、npm と TypeScript・Vite・Vitest・Oxlint の設定 |
| `services/` | Python のサービス（pymupdf_layout、paddle_ocr、stanza_syntax）。ソースとテスト |
| `docker/` | 各サービスの Dockerfile と、web の nginx 設定 |
| `scripts/` | 起動・停止・状態確認のスクリプト。Windows 用の PowerShell（`*.ps1`）と Linux 用の bash（`*.sh`、共通の関数は `common.sh`） |
| `docs/` | 利用者と開発者向けの文書 |
| `licenses/` | 第三者ライセンスの一覧（`THIRD_PARTY_NOTICES.md`）と原文 |
| `compose.yaml` | Docker Compose の構成（ビルドコンテキストはリポジトリ直下） |
| `benchmark/` | 評価資産（`develop` ブランチのみ） |

新しいファイルは、役割に応じて上の既存のディレクトリに置きます。リポジトリ直下にはファイルを増やさないでください。

## 実行環境

製品の実行環境は Docker です（例外は macOS の GPU モードで、Qwen と OCR・数式認識を macOS 上で直接実行します。[MACOS.md](MACOS.md)）。`compose.yaml` の 6 つのサービス（web、pymupdf-layout、paddle-ocr、stanza-syntax、Qwen 用の ollama、PLaMo 用の ollama-translate）を、`scripts/start.ps1` と `scripts/stop.ps1`（Linux では `scripts/start.sh` と `scripts/stop.sh`）で起動・停止します。通常の起動では既存のイメージを再ビルドしません。再ビルドは `-Rebuild`（`--rebuild`）で明示します（変更したサービスだけなら `-Service`（`--service`）を付けます）。CPU モードでは `compose.yaml` に `compose.cpu.yaml` を重ねます（`-CPU`、`--cpu`。[CPU_MODE.md](CPU_MODE.md)）。macOS の GPU モード以外に、Docker を使わない実行方法は追加しないでください。

Windows、Linux と macOS の CPU モードは、同じ `compose.yaml`、Dockerfile、サービスのコードを使います。OS ごとに異なるのは起動・停止・状態確認のスクリプトだけです。起動の手順や確認の内容を変えるときは、`*.ps1` と `*.sh` の両方を同じように変更してください。`*.sh` は `.gitattributes` で常に LF にしています。

開発用の道具だけをホストで使います。画面（TypeScript）の型検査・lint・単体テスト・本番ビルドはホストの Node.js で実行します。Node.js のバージョンは、Docker のビルドと同じ 24.19.0 を推奨します。Python のサービスは、それぞれの製品イメージの中でテストします。ホストに Python や venv は不要です。

## テスト

画面（`web/` で実行）：

```powershell
cd web
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Windows では、作業ディレクトリのドライブ文字が大文字（`F:\...`）のシェルから `npm test` を実行してください。小文字（`f:\...`）だと Vitest がモジュールを二重に読み込み、すべてのテストが「Cannot read properties of undefined (reading 'config')」で失敗します。

Python のサービス：作業中のソースを、製品イメージのコンテナに読み取り専用でマウントしてテストします。

```powershell
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/pymupdf_layout:/app:ro" -w /app pymupdf-layout python -m pytest -q -p no:cacheprovider tests
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/stanza_syntax:/app:ro" -w /app stanza-syntax python -m pytest -q -p no:cacheprovider tests
docker compose run --rm --no-deps -e PYTHONDONTWRITEBYTECODE=1 -v "${PWD}/services/paddle_ocr:/app:ro" -w /app paddle-ocr python -m pytest -q -p no:cacheprovider tests
```

ソースを変更したサービスは、確認後に `.\scripts\start.ps1 -Rebuild -Service <service>`（Linux では `./scripts/start.sh --rebuild --service <service>`）で製品イメージへ反映します。各サービスの詳細は `services/*/README.md`、評価の方法は `develop` ブランチの `benchmark/README.md` にあります。

## ブランチ

- `main`：製品。アプリケーションのコード、設定、利用者向けの文書、ライセンス。採用が決まった変更だけを統合します。
- `develop`：`main` の内容に加え、評価資産（`benchmark/`：評価スクリプト、テストセット、評価基準、報告書、採用した方式の記録）。
- 作業ブランチ：作業ごとの一時的なブランチです。製品の変更は `main` から、評価の作業は `develop` から作り、統合後に削除します。

`main` と `develop` は、変更が確認・採用された後に別々に統合します。製品の変更は `main` に 1 コミットで入れます。`develop` には、同じ製品の変更と、別のコミットで評価資産を入れます。評価資産は `main` に入れません。GitHub の既定のブランチは、初めて訪れた人がまず見るべき安定版の `main` のままにします。

置き換えた方式や採用しなかった方式のコード、テスト、評価スクリプト、記録は削除します。`legacy` や `archive` のようなディレクトリへ移して残すことはしません。Git の履歴に残っています。

## 作業ディレクトリ

- リポジトリのチェックアウトだけを恒久的な作業ディレクトリにします。その隣に、フェーズや作業ごとのフォルダを作らないでください。
- 2 つ目のチェックアウトがどうしても必要な場合（2 つのブランチを並べて比べるときなど）は、一時的な `git worktree` を使い、統合したらすぐに削除します（`git worktree remove` の後に `git worktree prune`）。削除の前に、未コミットの変更と未追跡のファイルを確認し、中にあるジャンクションやシンボリックリンクを先に外してください。ジャンクションの親フォルダを削除すると、リンク先まで削除されることがあります。
- 作業の一時ファイル（評価の実行結果、中間生成物、キャッシュ、使い捨てのスクリプト）は、チェックアウト内の `benchmark/results/` に置きます。Git の管理外です。コミットはせず、報告書が根拠にする記録だけをリポジトリに入れます。
- 評価に再び必要だが、コミットできない入力（論文、treebank）は `benchmark/local-data/` に置きます。ここも Git の管理外です。置くべきものは `benchmark/README.md` に記載しています。
- 論文などの著作権のある PDF、モデルの重み、Docker ボリューム、認証情報、大きなダウンロードデータはコミットしないでください（`.gitignore` で主なものを除外しています）。
- 作業を終えたら、その一時ファイル、worktree、統合済みの作業ブランチを削除します。

## 公開する資産と著作権

このリポジトリは公開されています。Git に追加するものは、Git の履歴にも残り、公開されることを前提にしてください。

- **公開用のスクリーンショットには、自作のデモ論文を使います。** README や文書の画面例には、デモ用の架空の論文 `docs/demo/demo-paper.pdf` を開いた画面を使い、実在する論文の本文・図表・出版社や学術誌のロゴが写らないようにします。この PDF は `docs/demo/demo-paper.html` を Chrome で A4 に印刷して作ります（手順はファイルの先頭のコメントにあります）。内容を変えるときも、実在する論文・出版社・学術誌の文章やデザインを使わず、架空の論文であることの表示を残します。
- **実在する論文の PDF は、原則としてコミットしません。** 評価や回帰テストに必要な論文 PDF は `benchmark/local-data/`（Git の管理外）に置きます。論文の本文をそのまま期待値にするテスト（PDF に対する回帰テストなど）も、論文と一緒に `benchmark/local-data/` に置きます。
- **テストや評価ケースの英文は、できる限り自作します。** 実在する論文で見つかった問題は、同じ文法構造・修飾関係・レイアウト上の特徴を持つ自作の英文や合成 PDF で再現してからテストにします。論文の書誌情報（著者名、タイトル、DOI、arXiv ID）を出典として記すことは構いません。
- **第三者の評価データは、利用条件と出典を確認します。** treebank などのデータセットは、ライセンスが再配布を認める範囲でのみ扱い、出典とライセンスを `licenses/THIRD_PARTY_NOTICES.md` に記載します。再配布できないもの（そのデータや論文の本文を含む評価記録を含む）は `benchmark/local-data/` に置きます。
- **第三者の画像・フォント・アイコンは、ライセンスを確認します。** 同梱するものは、配布元・バージョン・著作権表示・ライセンスを `licenses/THIRD_PARTY_NOTICES.md` に記載し、ライセンス原文を `licenses/` に保存します。
- **Git に追加する前に、公開できる資産か確認します。** 追加する画像・PDF・データ・長い英文について、作成者と利用条件が明らかなことを確認してからコミットします。公開してはいけないものを一度コミットすると、削除するには履歴の書き換えが必要になります。
