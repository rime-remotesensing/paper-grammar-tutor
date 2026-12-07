# Deterministic rebuild comparison (no LLM)

A = `phase2b/src`, B = `phase2b/src`; both rebuilt from the recorded Stanza output of the same
records (208 rows; 0 without a recorded parse skipped). Recorded effective core
differs from the rebuilt primary core in A: 0, B: 0 cases.

## A → B changes

cases changed: 0; per surface: {"status":0,"csr":0,"coreSet":0,"view":0,"tree":0,"treeRejected":0,"skeletonMismatches":0}

(none)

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
