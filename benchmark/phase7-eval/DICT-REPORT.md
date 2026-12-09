# Phase 7 既存の対訳用語データの調査（JMdict / Wikidata）

結論：**採用しません（比較実験・製品への実装は行いません）**。
現行手法（A）が誤訳した専門用語のうち、正しい訳語候補を一意に引けるのは 17 語中 3 語だけです。誤訳の大半を占める複合語の専門用語（11 語）は、どちらのデータにも日本語の訳がありません。
dev で得られる改善は最大でも 2〜4 語と見込まれ、採用規則（TERMS-CRITERIA.md：A より 3 用語以上の改善）を安定して満たす見込みがありません。そのため、指示に従い比較実験は行わず、報告のみとします。

## 1. 利用可能なデータとライセンス

| データ | ライセンス | 取得方法 | ローカル利用 | 容量 |
| --- | --- | --- | --- | --- |
| JMdict（英語版 `JMdict_e.gz`） | CC BY-SA 4.0（EDRDG） | `http://ftp.edrdg.org/pub/Nihongo/JMdict_e.gz` を一括取得 | 可 | 圧縮 10.6 MB、展開後 63 MB、219,482 見出し |
| Wikidata（構造化データ） | CC0 1.0 | API（wbsearchentities / wbgetentities）、SPARQL、またはダンプ | ダンプを使えば可。API を実行時に使うことは外部ネットワーク依存になるため不可 | 全件ダンプは 100 GB 超のため取得していません。今回は対象語だけを API で照会しました |

各ライセンスの出典は次のとおりです。
- JMdict：<https://www.edrdg.org/edrdg/licence.html>
- Wikidata：<https://www.wikidata.org/wiki/Wikidata:Licensing>

JMdict を利用する場合の条件：
- アプリの About／出典画面などで出典を明記すること。
- 少なくとも月 1 回、最新版に更新する手順を持つこと（Web サーバーの場合）。
- 改変物は同一または互換のライセンスで配布すること（継承）。
- 商用利用は可能です。

調査中、Wikidata の API は短時間の連続照会で「too many requests」（照会過多）を返しました。そのため、間隔を空けて再実行しています（照会の失敗は 0 件）。

## 2. 54 語でのカバー率

照合方法：
- 照合は全語に同じ規則を適用しました（個別の登録や調整はしていません）。
- JMdict は、英語の訳語（gloss）と用語（単数形・複数形を含む）の完全一致で照合しました。
- Wikidata は、英語ラベルまたは別名との完全一致で照合し、その項目の日本語ラベルと別名を候補としました。
- 正誤の判定には、評価セットの accept／reject の正規表現を使いました。

| 対象 | 語数 | 登録あり（JMdict / Wikidata / いずれか） | 正しい訳を候補に含む | 誤った訳を候補に含む | 候補がすべて正しい |
| --- | --- | --- | --- | --- | --- |
| 全体 | 54 | 21 / 24 / 29 | 22 | 11 | 4 |
| 専門用語 | 46 | 13 / 17 / 21 | 16 | 6 | 4 |
| 一般語 | 8 | 8 / 7 / 8 | 6 | 5 | 0 |
| **A が誤訳した専門用語** | **17** | **6 / 4 / 6** | **6（35%）** | 3 | 2 |

項目ごとの評価：
- **同義語・表記揺れ**：対応していません。どちらのデータも完全一致が前提で、`Commission errors` のような複数形・大文字や、`positive semidefinite`（Wikidata には "positive-semidefinite matrix" として存在）のような形の違いには対応できません。
- **分野の区別**：JMdict の分野タグ（math、comp など）は付いていない見出しが多く、区別に使えません（例：`regret` の 44 候補にはタグがありません）。Wikidata の説明文は分野の手がかりになりますが、日本語ラベルのない項目が多くあります。

## 3. A が誤訳した 17 語に対する正しい候補

| 用語 | A の訳 | 候補（✓ 正しい、✗ 誤り） | 評価 |
| --- | --- | --- | --- |
| statistical power | 統計的力 | 検出力✓ 検定力✓ | 一意で有効 |
| downwind | 下風側で | 風下✓（ほかに無関係な 1 件） | ほぼ有効 |
| bounded | 制限される | 有界✓ | 有効。ただし一般語の bounded（t-f02）でも 有界✗ が出る |
| regret | 平均後悔 | 44 件（リグレット✓、後悔✗ ほか） | 候補に埋もれ、主要な訳は誤り |
| scene | 園地 | 32 件（シーン✓、景色✗、場面✗ ほか） | 文脈で選べない |
| support（分布の台） | 支持 | 140 件（台✓、支持✗、支援✗ ほか） | 文脈で選べない |
| biomass burning、Commission errors、Omission errors、Aerosol optical depth、mild assumptions、cumulative regret、positive semidefinite、regret bounds、serial correlation、weld toe、species composition | — | なし | 11 語すべて日本語の訳がありません。Wikidata には aerosol optical depth、species composition、serial correlation、positive-semidefinite matrix の項目がありますが、日本語ラベルがありません |

候補を得られた割合：

| 範囲 | 語数 | 割合 |
| --- | --- | --- |
| 正しい候補を含む | 6/17 | 35% |
| 文脈なしで一意に正しい | 3/17 | 18% |
| 複合語の専門用語 | 0/11 | 0% |

## 4. 翻訳精度の改善の見込み（比較実験は行っていません）

- **dev**：A が誤訳し、候補のある専門用語は 4 語です（statistical power、downwind、regret、scene）。このうち regret と scene は 30〜40 件の一般的な訳に埋もれています。正しい訳を選ぶには文脈の判断が必要ですが、A が誤ったのはまさにその判断です。現実的な改善は約 2 語で、採用基準の 3 語に届きません。
- **final**：改善の上限は 2 語です（bounded、support）。
- **一般語の誤訳が増えるおそれ**があります。一般語 8 語のうち 5 語で、候補に誤訳（reject）が含まれます。
  - resolution → 分解能・解像度
  - bounded → 有界
  - regret（一般語）→ リグレット
  - host → ホスト

  一般語として使われている文に専門的な訳を示すと、Phase 7 で抑えた一般語の誤訳を増やす方向に働きます。

## 5. 時間への影響（実装した場合の見積もり）

- JMdict の索引の構築は 1.2 秒（252,686 件、起動時に 1 回）です。SQLite にしておけば検索はミリ秒未満です。
- 候補が多い語（support は 140 件）は、そのままでは文脈に入り切りません。上位を絞る規則が必要で、その分プロンプトが長くなり、呼び出し時間が延びます。

## 6. 実装・保守の負担

| データ | 負担 |
| --- | --- |
| JMdict | ・月 1 回の更新手順<br>・About／出典画面の追加（UI の変更）<br>・継承条件に従った派生 DB の配布管理<br>・品詞・分野による候補の絞り込み規則の実装と保守 |
| Wikidata | ・実行時の API 利用は不可<br>・ローカルで使うには全件ダンプ（100 GB 超）から日英ラベルを抽出する処理と、その定期更新が必要<br>・必要な複合語に日本語ラベルがないため、負担に見合いません |

## 7. 判断

- 採用しません。製品コードは変更していません。
- 誤訳の主な原因である複合語の専門用語が、既存の対訳データにないことを確認しました。
- 将来この問題に取り組む場合は、分野別の学術用語集（文部科学省の学術用語集など）が候補になります。ただし、ライセンスとローカルでの入手性が明確なものに限られます。今回の範囲では、利用条件が明確でローカル利用できる対象を確認できなかったため、調査していません。

## 再現方法

```
node --no-warnings benchmark/phase7-eval/dict-coverage.mts <JMdict_e.gz> benchmark/safety-eval/cases-phase7-terms.ts benchmark/phase7-eval/results/terms benchmark/phase7-eval/results/dict/coverage.json
```

- JMdict は F:\sugimoto\pgt-phase7-data\dict\jmdict\ に置いています（リポジトリには含めません）。
- Wikidata への照会は、約 1.5 秒間隔で行います。
