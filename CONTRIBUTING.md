# Contributing

## Runtime

Docker is the only supported runtime of the product: the six services of `compose.yaml` (web,
pymupdf-layout, paddle-ocr, stanza-syntax, the Qwen Ollama and the PLaMo translation Ollama),
started and stopped with `scripts/start.ps1` / `scripts/stop.ps1`. A normal start never rebuilds
an existing image; rebuild explicitly with `-Rebuild` (only the changed services with `-Service`).
Do not add a native (non-Docker) way of running the product.

Development tooling runs on the host only where it has to: Node.js for type checks, lint, unit
tests and the production build (`npm ci`, then the scripts of `package.json`). The Python
services are tested inside their own product images (see `docs/GETTING_STARTED.md`,
"開発時の検証"); no host Python or venv is needed.

On Windows, run `npm test` from a shell whose current directory uses the upper-case drive letter
(`F:\...`, not `f:\...`): with a lower-case drive letter Vitest loads its modules twice and every
test file fails with "Cannot read properties of undefined (reading 'config')".

## Branches

- `main` — the product: application code, configuration, user documentation and licenses.
  Only accepted work lands here.
- `develop` — everything in `main` plus the evaluation assets (`benchmark/`: evaluation scripts,
  test sets, criteria, reports and the records of the adopted methods).
- Work branches — temporary, one per task: created from `main` for product changes and from
  `develop` for evaluation work, deleted after integration.

`main` and `develop` are integrated separately and only after the change has been reviewed and
accepted: the product change lands as one commit on `main`; `develop` receives the same product
change and, as a separate commit, its evaluation assets. Evaluation assets never land on `main`.
GitHub's default branch stays `main`, the stable product a new visitor should see first.

Delete code, tests, evaluation scripts and records of methods that have been replaced or were not
adopted; do not move them into `legacy`/`archive` directories. Git history keeps them.

## Working directories

- The repository checkout is the only permanent working directory. Do not create per-phase or
  per-task folders next to it.
- When a second checkout is really needed (e.g. comparing two branches side by side), use a
  temporary `git worktree` and remove it (`git worktree remove`, then `git worktree prune`) as
  soon as the work is integrated. Before removing it, check for uncommitted changes and untracked
  files, and remove any directory junction or symlink inside it first (deleting a junction's
  parent can delete the junction's target).
- Put temporary files of any task — evaluation runs, intermediate outputs, caches, scratch
  scripts — in `benchmark/results/` of the checkout, which is ignored by git. Do not commit them;
  copy into the repository only the records a report actually relies on.
- Evaluation inputs that are needed again but must not be committed (papers, treebanks) live in
  `benchmark/local-data/`, also ignored by git; `benchmark/README.md` lists what is expected there.
- Never commit papers or other copyrighted PDFs, model weights, Docker volumes, credentials or
  large downloaded data (`.gitignore` covers the usual cases).
- When a task is finished, delete its temporary files, worktrees and merged work branches.
