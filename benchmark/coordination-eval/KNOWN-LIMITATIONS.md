# 並列述語と共有要素：既知の制約・別の問題（2026-12-13）

## 1. 解析が目的語を最後の述語に係らせる場合（方針：共有を表示しない）

評価文の不合格 4 件（s10、s13、x07、x08）はすべてこの形です。

| 評価文 | Stanza の解析 | 表示 |
| --- | --- | --- |
| s10 We downloaded, filtered, and mosaicked the Sentinel-2 images of the study area. | images→mosaicked | images は mosaicked の目的語 |
| s13 We normalized and compared the reflectance values of the two sensors. | values→compared | values は compared の目的語 |
| x07 We collected and then analyzed the data. | data→analyzed | data は analyzed の目的語 |
| x08 We set up and carried out the experiment. | experiment→carried | experiment は carried out の目的語 |

この形は、自動詞との並列（既存の評価文の `The sensor operates continuously and reports anomalies …`：共有ではない）と解析上区別できません。区別には動詞の他動性（語彙）の判断が必要になり、特定の単語に依存しない方針に反します。**誤った共有関係を表示しないことを優先し、共有を推測しない現在の方針を維持します**（2026-12-13 に採用）。前の述語には目的語を表示せず、文型は「SV / SVO」のように表示されます。

既存の評価文で、同じ形で本来は共有の文：`The first model overestimates and the second model underestimates peak discharge …`（述語それぞれに主語がある）、`benchmark/local-data/` の Phase 7 評価文にある相関接続 not only … but also の文（二つの動詞が目的語を共有）。

## 2. 述語の後ろの修飾語

すべての述語に係るのか最後の述語だけに係るのかは語順から決まらないため、「修飾（A・B 全体、または B に係る）」と表示し、共有は断定しません。解析が最後の述語に係らせた修飾語（`… washed, and dried at 60 degrees`）は、その述語の下に表示します。

## 3. 別の構文解析・表示の問題（今回の修正に含めない）

**主語を持つ述語に並列された述語が、最初の主語の並列述語として基本の骨格に表示される。**

- 評価文 x01：`We preprocessed and classified the images, and the resulting maps were validated and compared with field observations.`
- Stanza：validated（主語 the resulting maps）は preprocessed に並列、compared は validated に並列。
- 基本の骨格：S：We / V：preprocessed / V：and classified / O：the images（preprocessed・classified に共通）/ **V：and compared**。compared の主語は the resulting maps で、We ではありません。
- Structure Tree は正しく、compared を主語 the resulting maps の下に表示します。
- 原因の見込み：`syntax/syntaxView.ts` が、自分の主語を持たない述語を最初の主語の並列述語として扱い、主語を持つ述語（validated）に並列されていることを見ていない。
- 修正前（main `22c6a11`）から同じ表示です。共有要素の判定とは別の問題として、別途改善を検討します。

**並列された要素をまとめる見出しの行に、語が表示されない。**（2026-12-13、数式認識の製品環境の確認で発見）

- 解析が目的語・補語をカンマで並べた要素（`a, ..., b` の形）の並列として返すと、Structure Tree にまとまりの見出しの行（「目的語」「補語」）が役割名だけで表示され、その下に各要素が「並列要素」として並びます。見出しの行を選んでも原文のハイライトはなく、「この部分の読解メモはありません」と表示されます。
- 数式を含まない文でも、数式の部分が文字のまま（変更前の数式認識の出力）でも同じ表示です。数式認識の変更によるものではありません。

## 4. 画面で確認した既存の挙動（変更していない）

- 折りたたまれた句の行（`Time Series of Conditional NF Probabilities`）を選ぶと、原文のハイライトはその行の中心部分（`Time Series`）だけです。修正前の目的語の行と同じ挙動です。
- 1 語だけの要素（`stable`）は「選択した部分の読み方」の対象にならず、「この部分の読解メモはありません」と表示されます。子を持たなくなった 1 語の述語（`Deriving`、`collected`）も同様です（修正前から、子を持たない 1 語の述語は対象外）。
- 「選択した部分の読み方」は Qwen が生成します。共有の目的語に読解メモが返らないことが 1 回ありました（`We collected and analyzed the data.`、同じ文を 3 回実行して 2 回は共有を説明するメモ：「「the data」は「collected」と「analyzed」の共通目的語である」）。
