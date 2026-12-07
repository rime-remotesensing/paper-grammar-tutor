# Deterministic rebuild comparison (no LLM)

A = `phase2c/src`, B = `phase3/src`; both rebuilt from the recorded Stanza output of the same
records (208 rows; 0 without a recorded parse skipped). Recorded effective core
differs from the rebuilt primary core in A: 0, B: 0 cases.

## A → B changes

cases changed: 0; per surface: {"status":0,"csr":0,"coreSet":0,"view":0,"tree":0,"treeRejected":0,"skeletonMismatches":0}

(none)

## B vs recorded display (rebuild fidelity)

checked 208; differing 1

- phase2b:p2b-multi-three: view differs 
