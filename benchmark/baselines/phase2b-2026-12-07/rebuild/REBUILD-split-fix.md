# Deterministic rebuild comparison (no LLM)

A = `phase2b/src`, B = `phase2b/src`; both rebuilt from the recorded Stanza output of the same
records (208 rows; 0 without a recorded parse skipped). Recorded effective core
differs from the rebuilt primary core in A: 0, B: 0 cases.

## A → B changes

cases changed: 1; per surface: {"status":0,"csr":1,"coreSet":1,"view":1,"tree":0,"treeRejected":0,"skeletonMismatches":0}

- **phase2b:p2b-multi-three** (csr, coreSet, view)
  - csr: `[{"kind":"clause","traits":["multipleSentences"],"reliability":{"level":"low","reasons":["sentenceSplitNotParsed"]},"uncertainties":["sentenceSplitNotParsed"],"topFivePattern":{"applicable":true,"pattern":"SV"},"phrase":null},{"kind":"clause","traits":["multipleSentences"],"reliability":{"level":"low","reasons":["sentenceSplitNotParsed"]},"uncertainties":["sentenceSplitNotParsed"],"topFivePattern"` → `[{"kind":"clause","traits":["multipleSentences"],"reliability":{"level":"low","reasons":["sentenceSplitNotParsed"]},"uncertainties":["sentenceSplitNotParsed"],"topFivePattern":{"applicable":true,"pattern":"SV"},"phrase":null},{"kind":"clause","traits":["multipleSentences"],"reliability":{"level":"low","reasons":["sentenceSplitNotParsed"]},"uncertainties":["sentenceSplitNotParsed"],"topFivePattern"`
  - coreSet: `{"subject":{"text":"The data","start":0,"end":8},"subjectHead":{"text":"data","start":4,"end":8},"subjectPresentationText":null,"predicateCores":[{"predicateCoreId":"predicate-1","relation":"main","connector":null,"verb":{"text":"were filtered","start":9,"end":22},"indirectObject":null,"object":null,"complement":null,"indirectObjectPresentationText":null,"objectPresentationText":null,"complementPr` → `{"subject":{"text":"The data","start":0,"end":8},"subjectHead":{"text":"data","start":4,"end":8},"subjectPresentationText":null,"predicateCores":[{"predicateCoreId":"predicate-1","relation":"main","connector":null,"verb":{"text":"were filtered","start":9,"end":22},"indirectObject":null,"object":null,"complement":null,"indirectObjectPresentationText":null,"objectPresentationText":null,"complementPr`
  - view: `{"state":"structure","kind":"clause","kindLabel":"完全な文（主節あり）","notices":["この選択範囲には2つの文が含まれています。基本の骨格は1文目について表示します（構文解析は全体を1つの文として行っているため、2文目以降の構造は参考です）。"],"clause":{"heading":null,"subject":{"mode":"overt","text":"The data","head":"data"},"verb":"were filtered","indirectObject":null,"object":null,"complement":null,"patternText":"SV","patternApplicable":true},"phrase":null,"unitCount":2}` → `{"state":"structure","kind":"clause","kindLabel":"完全な文（主節あり）","notices":["この選択範囲には3つの文が含まれています。基本の骨格は1文目について表示します（構文解析は全体を1つの文として行っているため、2文目以降の構造は参考です）。"],"clause":{"heading":null,"subject":{"mode":"overt","text":"The data","head":"data"},"verb":"were filtered","indirectObject":null,"object":null,"complement":null,"patternText":"SV","patternApplicable":true},"phrase":null,"unitCount":3}`

## B vs recorded display (rebuild fidelity)

checked 208; differing 23

- candidates:title-target: view differs 
- candidates:title-np-colon: view differs 
- candidates:title-pp: view differs tree differs
- candidates:title-gerund: view differs 
- candidates:heading-numbered: view differs 
- candidates:heading-results: view differs 
- candidates:heading-study-area: view differs 
- candidates:caption-np-derived: view differs 
- candidates:caption-np-table: view differs 
- candidates:np-comparison: view differs 
- candidates:np-effect: view differs 
- candidates:pp-contrast: view differs tree differs
- candidates:pp-each: view differs tree differs
- phase2b:p2b-title-np-of: view differs 
- phase2b:p2b-title-colon: view differs 
- phase2b:p2b-title-and: view differs 
- phase2b:p2b-heading-intro: view differs 
- phase2b:p2b-heading-related: view differs 
- phase2b:p2b-caption-fig: view differs 
- phase2b:p2b-np-relationship: view differs 
- phase2b:p2b-pp-under: view differs tree differs
- phase2b:p2b-pp-addition: view differs tree differs
- phase2b:p2b-multi-three: view differs 
