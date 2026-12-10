# 開発への参加

## リポジトリの構成

| パス | 内容 |
| --- | --- |
| `web/` | 画面（React と TypeScript）。ソース（`src/`）、静的アセット（`public/`）、単体テスト（`tests/`）、npm と TypeScript・Vite・Vitest・Oxlint の設定 |
| `services/` | Python のサービス（pymupdf_layout、paddle_ocr、stanza_syntax）。ソースとテスト |
| `docker/` | 各サービスの Dockerfile と、web の nginx 設定 |
| `scripts/` | 起動・停止・状態確認の PowerShell スクリプト |
| `docs/` | 利用者と開発者向けの文書 |
| `licenses/` | 第三者ライセンスの一覧（`THIRD_PARTY_NOTICES.md`）と原文 |
| `compose.yaml` | Docker Compose の構成（ビルドコンテキストはリポジトリ直下） |
| `benchmark/` | 評価資産（`develop` ブランチのみ） |

新しいファイルは、役割に応じて上の既存のディレクトリに置きます。リポジトリ直下にはファイルを増やさないでください。

## 実行環境

製品の実行環境は Docker だけです。`compose.yaml` の 6 つのサービス（web、pymupdf-layout、paddle-ocr、stanza-syntax、Qwen 用の ollama、PLaMo 用の ollama-translate）を、`scripts/start.ps1` と `scripts/stop.ps1` で起動・停止します。通常の起動では既存のイメージを再ビルドしません。再ビルドは `-Rebuild` で明示します（変更したサービスだけなら `-Service` を付けます）。Docker を使わない実行方法は追加しないでください。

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

ソースを変更したサービスは、確認後に `.\scripts\start.ps1 -Rebuild -Service <service>` で製品イメージへ反映します。各サービスの詳細は `services/*/README.md`、評価の方法は `develop` ブランチの `benchmark/README.md` にあります。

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
- README や文書のスクリーンショットには、実在する論文を写さないでください。デモ用の架空の論文 `docs/demo/demo-paper.pdf` を使います。この PDF は `docs/demo/demo-paper.html` を Chrome で A4 に印刷して作ります（手順はファイルの先頭のコメントにあります）。内容を変えるときも、実在する論文・出版社・学術誌の文章やデザインを使わず、架空の論文であることの表示を残してください。
- 論文などの著作権のある PDF、モデルの重み、Docker ボリューム、認証情報、大きなダウンロードデータはコミットしないでください（`.gitignore` で主なものを除外しています）。
- 作業を終えたら、その一時ファイル、worktree、統合済みの作業ブランチを削除します。
