# PLaMo Community License（第三者ライセンス）

**Built with PLaMo**

Paper Grammar Tutor は、参考訳と専門用語の訳に、株式会社Preferred Networks（PFN）の翻訳モデル PLaMo 3 Translate を利用できます。このディレクトリには、そのモデルに適用される PLaMo Community License の原文と、利用者が確認すべき主な条件の要約を置いています。

**このライセンスは Paper Grammar Tutor 自身のライセンスではありません。** Paper Grammar Tutor のコードは、リポジトリ直下の [`LICENSE`](../../LICENSE) に示すとおり AGPL-3.0-only です。PLaMo が AGPL へ再ライセンスされることはありません。

## 保存しているファイル

| ファイル | 内容 | 出典（PFN 公式リポジトリ） |
| --- | --- | --- |
| [`LICENSE-ja.txt`](LICENSE-ja.txt) | PLaMoコミュニティライセンス契約（日本語原文） | <https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF/blob/main/LICENSE/ja> |
| [`LICENSE-en.txt`](LICENSE-en.txt) | PLaMo Community License Agreement（英語原文） | <https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF/blob/main/LICENSE/en> |

- 版：2025年2月25日制定、2026年11月9日改定、2026年11月17日改定。
- 取得日：2026年12月9日。
- 原文は改変せずに保存しています。
- 契約は PFN が変更することがあります（第12条）。利用する前に、出典の最新版を確認してください。

## モデル

| 項目 | 内容 |
| --- | --- |
| モデル | PLaMo 3 Translate 2B（GGUF、Q4_K_M、約 1.8 GB） |
| 公式配布元 | <https://huggingface.co/pfnet/plamo-3-translate-2b-GGUF> |
| Ollama での名前 | `hf.co/pfnet/plamo-3-translate-2b-GGUF:Q4_K_M` |

- Paper Grammar Tutor のリポジトリ、Docker イメージ、配布物には、PLaMo のモデルの重みも Docker ボリュームも含めていません。
- 利用者がライセンスを確認して同意した場合に限り、利用者自身が公式配布元から取得します。同意の方法は `.\scripts\start.ps1 -AcceptPlamoLicense`（Linux では `./scripts/start.sh --accept-plamo-license`）、または `.env` に `PGT_PLAMO_LICENSE=accept` を書いて起動スクリプトを実行することです。
- 取得したモデルは、利用者の Docker ボリューム（`ollama-translate-models`）に保存されます。
- 同意しない場合、PLaMo は取得されず、参考訳と専門用語の訳は Qwen が作成します。実際に使われた翻訳モデルは、画面の「参考訳」欄に表示されます。

## 利用者が確認すべき主な条件

以下は要約です。法的な判断には**原文が優先します**。

- **利用者の条件**：18歳以上、または居住国で単独で契約できる年齢であることが必要です。それ以外の場合は、親権者・法定代理人の同意が必要です（第2条）。
- **個人・学術利用**：無償です。登録は不要です（第3条）。
- **商用目的**：次の両方を満たす場合に限り利用できます（第3条第3項）。条件を満たさない場合は、PFN から商用ライセンスを取得する必要があります。
  - PFN の[公式登録ページ](https://forms.gle/mTL8tBLrMYXKNZD56)への事前登録。
  - 利用者または関係会社の直近事業年度の収入・売上が10億円以下であること。

  商用目的には、事業での利用、製品・サービスの開発や提供、**組織内部での利用**が含まれます（第1条第10号）。
- **第三者への提供**：Paper Grammar Tutor をモデルとあわせて第三者へ提供する場合（同梱、ダウンロード、ネットワーク経由など）は、第4条第1項の条件があります。ライセンスのコピーの提供、「Built with PLaMo」の表示、PLaMo を使って作成した AI モデルの名称に「PLaMo」を含めることなどです。
  - 本プロジェクトはソースコードを公開しているため、第4条第2項の「エンドユーザー限定提供」の特例にはあたりません（同項第4号）。この特例を前提にしないでください。
- **Built with PLaMo の表示**：本プロジェクトは、README、`licenses/THIRD_PARTY_NOTICES.md`、このファイル、画面のフッターに「Built with PLaMo」を表示しています。
- **翻訳結果の公表**（第5条第1項・第2項）：PLaMo 3 Translate は、入力の翻訳だけを行う「変換モデル」です（第1条第6号）。
  - その訳は、PLaMo の生成物である旨を示さずに公表できます。
  - ただし、訳を書籍・論文その他の独立した長文の公表物の全部または実質的な部分として公表する場合は、奥付・謝辞・末尾などに、PLaMo を翻訳に利用した旨を明示する必要があります。
- **学習への利用**（第5条第3項・第4項）：
  - 翻訳結果を使って学習したモデルは派生モデルとなり、PLaMo Community License の条件の下でのみ利用・配布・商業化できます。
  - 翻訳結果（それを含むデータセット）を、学習目的で、または学習に使える形で第三者に提供・公開する場合は、そのデータで学習したモデルにこのライセンスが適用されることを、受け手が分かる方法で表示する必要があります。
- **禁止される行為**：法令・公序良俗に反する行為、第三者の権利の侵害、生成物を PFN の公式見解と誤認させる行為、虚偽の情報の発信などが禁止されています（第6条）。
- **保証の否認と重要な判断での利用**：モデルと翻訳結果は保証なしで提供されます（第7条第1項）。法律・医療・金融・人物評価などの重要な判断で、翻訳結果を唯一の根拠にしてはいけません（第7条第2項）。利用とその結果の責任は利用者が負います（第7条第3項）。

## 本プロジェクトの評価用データ

`develop` ブランチの評価用データ（`benchmark/phase7-eval/results/`）の一部には、PLaMo の翻訳結果が含まれます。該当ファイルとその扱いは、同ディレクトリの `PLAMO-OUTPUT-NOTICE.md` に記載しています。
