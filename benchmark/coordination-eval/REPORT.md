# 並列述語における共有要素の扱い（2026-12-13）

## 1. 問題

`Deriving and Combining Time Series of Conditional NF Probabilities (Step 1)` で、基本の骨格が `V：Deriving / O：Time Series of Conditional NF Probabilities / V：and Combining（並列述語）`、Structure Tree が目的語を `Deriving` の下にだけ表示していました。`Combining` にも係る共通の目的語であることが表現されていませんでした。

## 2. 原因

Stanza（1.14.0 accurate-dep）の解析は Universal Dependencies の規約どおりで、誤りではありません。

| 英文 | Stanza の解析（主要部） |
| --- | --- |
| Deriving and Combining Time Series of … (Step 1) | Deriving=root、Combining=conj→Deriving、Series=obj→Deriving、Probabilities=nmod→Series、Step=dep→Deriving |
| We collected and analyzed the data. | data=obj→collected、analyzed=conj→collected |
| We collected the samples and analyzed the data. | samples=obj→collected、data=obj→analyzed |
| We collected and analyzed the data and images. | data=obj→collected、images=conj→data |
| The model is and remains stable. | stable=root、is=cop→stable、remains=conj→is |
| We collected, processed, and analyzed the data. | processed・analyzed=conj→collected、data=obj→collected |
| The method reduces noise and improves accuracy. | noise=obj→reduces、accuracy=obj→improves |
| We collected the data and slept. | data=obj→collected、slept=conj→collected |

UD では、並列された述語が共有する要素は最初の述語に係ります。解析結果からは「最初の述語に係る」ことしか分からず、共有かどうかは語順で判断する必要があります。変換（`buildSentenceCoreSetFromStanzaTokens` の述語ごとの O/C、`clauseTree.ts` の述語ごとの子）は、係り先の述語の要素としてそのまま表示していたため、共有の目的語が最初の述語だけのものに見えていました。文型も「SVO / SV」になっていました。コピュラに並列された動詞（is and remains）は述語として扱われず、Tree では「並列された節」として表示されていました。

## 3. 判定方法（`web/src/features/grammar/domain/syntax/sharedDependents.ts`）

並列された述語のうち、ある述語に係る要素が、その述語に並列された後の述語より後ろにあり、間にその後の述語の要素（目的語・修飾語など）がないとき、その要素はその述語と後の述語の両方と一緒に読まれます（英語の語順では、後の述語を越えて前の述語だけに係ることはできません）。そのうえで要素の種類で分けます。

| 要素 | 扱い | 条件 |
| --- | --- | --- |
| 目的語・間接目的語・補語（obj / iobj / ccomp / 名詞・形容詞の xcomp） | **共有**（共通目的語・共通補語） | 共有する述語が同じ種類の要素や自分の主語を持たないこと |
| 修飾語（obl / advmod / advcl / 動詞の xcomp） | **共有の可能性**（断定しない） | すべての述語に係るのか最後の述語だけに係るのかは語順から決まらないため |
| 括弧付きの補足（dep / appos） | 並列全体の補足 | 共有は主張しない |
| コピュラに並列された動詞（is and remains） | コピュラの補語を共有 | その動詞が接続詞・句読点・副詞のほかに何も持たないこと |

後の述語の前にある要素（collected **the samples** and analyzed …）は、その述語だけのものです。解析が後の述語に係らせた要素（collected and then analyzed **the data**、Stanza: data→analyzed）は、その述語だけのものとして扱い、共有を推測しません。特定の単語は参照しません。

## 4. 表示

| | 変更前 | 変更後 |
| --- | --- | --- |
| 基本の骨格 | V：Deriving / O：Time Series of … / V：and Combining（並列述語）/ 型：該当なし | V：Deriving and Combining / O：Time Series of Conditional NF Probabilities / 型：該当なし（定形動詞がないため） |
| Tree | Deriving（述語）└ Time Series（目的語）└ of …（後置修飾）、Step 1（修飾）／ and Combining（並列述語） | [Deriving ／ and Combining]（並列の枠）、Time Series（共通目的語（Deriving・Combining））└ of Conditional NF Probabilities（後置修飾（前置詞句））、(Step 1)（補足・同格） |

- 基本の骨格：すべての述語がすべての共有要素を共有し、ほかに要素を持たず、動詞の間に接続詞・コンマしかないときは、V を 1 行にまとめます（`collected, processed, and analyzed`、`is and remains`）。一部の述語だけが共有するときは、最後の共有する述語の後に「O：the data（processed・analyzed に共通）」と表示します。文型は共有を反映します（We collected and analyzed the data.：SVO / SV → SVO）。
- Tree：共有要素は並列の枠の後に 1 回だけ表示し、ラベルに共有する述語を書きます。修飾語は「修飾（trained・evaluated 全体、または evaluated に係る）」と表示し、ツールチップの修飾先は主語ではなく述語の候補を示します。展開・折りたたみ、ハイライト、行の選択は従来どおりです。
- 選択した部分の読み方（Reading Guide）と学習支援の文脈には、対象の役割として「目的語（並列する述語「Deriving」「Combining」に共通）」、修飾語の係り先として述語の候補を渡します。
- 語彙の文中での働き、表現・語法は変わりません（語彙の役割は係り関係から「目的語」のままです）。通常表示と Floating Analysis は同じ部品で表示します。
- CSR（スキーマ v4）は `ClauseNode.sharedArguments` を持ち、共有する各述語の O/C に同じ要素を入れます。凍結した変換 `buildSentenceCoreSetFromStanzaTokens`（96 文の parity test）は変更していません。

## 5. 結果

### 新しい評価文（`cases.json`、43 件）

| 分類 | 変更前 | 変更後 |
| --- | --- | --- |
| shared（共有） | 0/15 | 13/15 |
| individual（個別の目的語・補語） | 8/8 | 8/8 |
| notShared（共有しない並列） | 6/6 | 6/6 |
| modifier（述語の後ろの修飾語） | 1/3 | 3/3 |
| inputKind（名詞句・動名詞句・不定詞句・完全な文） | 2/3 | 3/3 |
| complex（複数の並列を含む文） | 1/8 | 6/8 |
| 合計（件） | 18/43 | 39/43 |
| 合計（項目） | 135/196 | 186/196 |

個別の要素（own 27/27）、共有を断定しない修飾語（notAsserted 12/12）、共有なし（noShared 13/13）は変更後も全件合格です（変更前は共有を一切表示しないため、これらは自明に合格していました）。Tree の機械的な検査（表示されない語、重複、順序、骨格との不一致、原文との対応）は変更前後とも 43/43 です。

### 既存の評価文（`results/regression.json`）

| セット | 件数 | 変更された件数 |
| --- | --- | --- |
| 開発用（Phase 4/5） | 294 | 0 |
| hold-out（Phase 5） | 40 | 0 |
| 内部構造（Phase 5 final check） | 18 | 0 |
| Phase 6 解析 | 11 | 0 |
| Phase 7（語彙・表現・用語） | 77 | 0 |

基本の骨格の表示データには、続く V の行ごとに空の `shared: []` が加わりますが、それ以外の差分（骨格、Tree、語彙、Reading Guide の対象、通知）はありません。機械的な検査の結果も変更前と同じです。既存の評価文には 43 組の並列された述語がありましたが、後の述語の後ろに前の述語の要素がある文は一つもありませんでした。今回の構造は既存の評価資産では検証されていなかったことになり、新しい評価文で補いました。

web の単体テスト：main 1221 件、develop 1109 件がすべて合格（新規 `coordinatedPredicateSharing.test.ts` 49 件を含む）。

## 6. 残る問題・曖昧な構造

1. **解析が目的語を最後の述語に係らせる場合は共有を表示しません**（この方針を維持することを 2026-12-13 に決定。`KNOWN-LIMITATIONS.md` の 1）（不合格 4 件：s10、s13、x07、x08）。例：`We normalized and compared the reflectance values …`（values→compared）、`We collected and then analyzed the data`（data→analyzed）、`We set up and carried out the experiment`（experiment→carried）。この形は、自動詞との並列（既存の評価文の `The sensor operates continuously and reports anomalies …`：共有ではない）と解析上区別できません。他動詞かどうかを語彙で判断することになるため、推測しません。既存の評価文では、同じ形で本来は共有の文が 2 件ありました（主語がそれぞれにある `The first model overestimates and the second model underestimates peak discharge …`、`benchmark/local-data/` の Phase 7 評価文の相関接続 not only … but also で二つの動詞が目的語を共有する文）。
2. **述語の後ろの修飾語は「全体、または最後の述語」として表示します。** `Samples were collected, washed, and dried at 60 degrees` のように解析が最後の述語に係らせた場合はその述語の下に表示し、最初の述語に係らせた場合は候補として表示します。どちらの解釈かは文脈によります。
3. 主語を持つ述語との共有（`We designed and they built the system`）は扱いません（並列された節として表示）。
4. 最初の述語の前の修飾語（`We carefully collected and analyzed …` の carefully）は、解析どおり最初の述語の下に表示します。
5. 別の問題（今回の修正に含めない）：x01 で、主語 the resulting maps を持つ validated に並列された compared を、基本の骨格が主語 We の並列述語として表示します（修正前から同じ）。`KNOWN-LIMITATIONS.md` の 3 に記録しました。
6. 共有する述語の後に別の述語が続く場合（x04、x06：`identified and removed outliers and then interpolated …`）は、共有要素の行を述語の並列の枠の中に、語順どおりに置きます（枠を分けず、最後の述語の接続詞も表示します）。
7. 期待する解釈は AI が作成した仮の正解です。

## 7. ブラウザでの確認（2026-12-13）

web イメージだけをこの変更で再ビルドし（ほかのサービス・モデルは変更なし）、Chrome（headless）で実際の画面を確認した後、web を元のイメージに戻しました。記録：`browser/browser-check.json`、画面：`browser/shots/`（スクリプト：`browser/browser-check.ts`、`browser/floating-screenshot.ts`）。

| 英文 | 基本の骨格（画面） | 文型 | Structure Tree（画面） |
| --- | --- | --- | --- |
| Deriving and Combining … (Step 1) | V：Deriving and Combining / O：Time Series of Conditional NF Probabilities | 該当なし（定形動詞がないため） | [Deriving 述語 / and / Combining 並列述語] の枠の後に「Time Series of Conditional NF Probabilities　共通目的語（Deriving・Combining）」、「(Step 1)　補足・同格」 |
| We collected and analyzed the data. | S：We / V：collected and analyzed / O：the data | SVO | We の下に [collected / and / analyzed] の枠、その後に「the data　共通目的語（collected・analyzed）」 |
| We collected the samples and analyzed the data. | S：We / V：collected / O：the samples / V：and analyzed（並列述語）/ O：the data | SVO | collected の下に the samples（目的語）、analyzed の下に the data（目的語） |
| The model is and remains stable. | S：The model / V：is and remains / C：stable | SVC | [is / and / remains] の枠の後に「stable　共通補語（is・remains）」 |
| We collected the data and slept. | S：We / V：collected / O：the data / V：and slept（並列述語） | SVO / SV | collected の下に the data（目的語）、slept は子なし |
| We collected, processed, and analyzed the data. | S：We / V：collected, processed, and analyzed / O：the data | SVO | [collected / processed / and / analyzed] の枠の後に「the data　共通目的語（collected・processed・analyzed）」 |

- 共有要素の行：ツールチップ「共有する述語: Deriving / Combining」。選択すると原文のハイライトはその部分（the data / stable / Time Series）。
- 展開・折りたたみ：共通目的語「Time Series …」は折りたたまれた 1 行で始まり、展開すると「of Conditional NF Probabilities　後置修飾（前置詞句）」が表示され、再び折りたためます。
- 選択した部分の読み方（Qwen）：例「「the data」は「collected」と「analyzed」の共通目的語である」「「the samples」は「collected」の目的語です」。
- Floating Analysis：6 文すべてで、基本の骨格と Structure Tree の行・ラベルが通常表示と一致（`browser/shots/*-4-floating.png`、`*-5-floating-tree.png`）。
