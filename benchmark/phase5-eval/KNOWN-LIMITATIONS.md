# Known limitations after Phase 5 (kept for later phases; no sentence-specific rule is to be added)

| case | display (B1) | cause |
|---|---|---|
| h24-passive-citation "The susceptibility classes were defined by quantile thresholds in the original assessment." | "in the original assessment" inside the by-PP (A: on the verb) | model: PP attachment of Bt |
| d33-long-50 "… combined terrain attributes, seasonal rainfall summaries, and vegetation indices from three sensors …" | "from three sensors" shown as an aside of the first coordinated noun | model attaches the shared PP to the first conjunct; conversion shows a comma-separated dependent of a member as its aside |
| math-in-adjunct "The weights are updated as w ← w − η∇L at each iteration." | the minus sign as a coordination connector ("w ← w" / "η∇L") | model: "−" tagged CCONJ |
| title-question "How does cloud cover affect burned area detection?" | validation-failed (all conditions) | pre-existing: subject / verb overlap of a question |
| h5-19 "It remains unclear whether the observed trend reflects …" | subject empty → fragment; whether-clause inside the complement | conversion: expletive with an extraposed clause |
| h5-14 "This approach allows users to estimate …" | users as indirect object, pattern not classified | model (Bt: iobj + xcomp) |
| n22 relative clause "where the fires occurred" | "where" labelled 前置き inside the relative clause | conversion: relative adverb label |
| h5-40 second that-clause | coordinated object clauses shown as subject branches | conversion: coordinated clause object |
| c1 (ocab280 abstract: an object followed by a colon list of two named methods) | the colon list is shown under the object (where it is written), but the parse attaches it to the noun inside the object's prepositional phrase | model: attachment of the list (the vocabulary card says 同格 without a head) |
| PP attachment inside phrases ("in 3 field campaigns with increasingly diverse land cover types" (case c2), "with a robust procedure under repeated cross-validation") | the inner row follows the parse (noun attachment); a verb attachment is also possible | model / genuine ambiguity: shown as parsed, never re-attached; inner rows start collapsed |
| "makes it easy to read" (object gap) | "it" not labelled 形式目的語 | by design: with a gap "it" may be the infinitive's object |
| a coordination container row ("of" of a coordinated "of X and Y", case c2) | hovering it highlights its own row text only | pre-existing interaction of container rows |
| vocabulary card of the verb "models" (the verb of the relative clause on the second list member of case c1) | Japanese gloss 「モデル」 (the noun) although the card's grammar says 動詞 | learning support (LLM gloss), not syntax: recorded only, no further syntax work in Phase 5 |

Open (not conversion): distribution of an image containing the trained Stanza / ELECTRA models to third
parties (model licence Apache-2.0; training data incl. UD GUM under CC BY-NC-SA 4.0) — to be decided
before such distribution.
