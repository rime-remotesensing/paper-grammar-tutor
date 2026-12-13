/**
 * CPU mode -- compares learning-run.ts records of the same cases (cold runs), e.g. GPU vs CPU, and GPU
 * vs a second GPU run as the reference for the run-to-run variation of Qwen's sampling (temperature 0.1).
 * Per case: the Basic Skeleton and Structure Tree (Stanza), the vocabulary words and their meanings,
 * the reference translation and its source (PLaMo / Qwen), the Reading Guide targets, steps and
 * expressions, and whether every area was produced. Prints and writes counts only (no text).
 *
 * node --no-warnings benchmark/cpu-mode-eval/compare-learning.ts --pairs gpu-cpu=a.jsonl:b.jsonl,gpu-gpu=a.jsonl:c.jsonl --out <summary.json>
 */
import { readFileSync, writeFileSync } from 'node:fs'

const arg = (n: string) => { const i = process.argv.indexOf(`--${n}`); return i >= 0 ? process.argv[i + 1] : undefined }
const load = (file: string) => new Map(readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => r.cache === 'cold').map((r) => [r.id, r]))

const jaccard = (a: string[], b: string[]) => {
  const A = new Set(a), B = new Set(b)
  const inter = [...A].filter((x) => B.has(x)).length
  return A.size + B.size === inter ? 1 : inter / (A.size + B.size - inter)
}

function compare(a: any, b: any) {
  const va = (a.learning?.vocabulary ?? []).map((v: any) => v.word.toLowerCase()), vb = (b.learning?.vocabulary ?? []).map((v: any) => v.word.toLowerCase())
  const meaningsA = new Map((a.learning?.vocabulary ?? []).map((v: any) => [v.word.toLowerCase(), v.meaning]))
  const shared = vb.filter((w: string) => meaningsA.has(w))
  const ta = (a.readingGuide?.targets ?? []).map((t: any) => `${t.role}:${t.displayText}`), tb = (b.readingGuide?.targets ?? []).map((t: any) => `${t.role}:${t.displayText}`)
  return {
    complete: [a, b].map((r) => r.syntax?.state === 'structure' && r.learning?.status === 'ready' && r.readingGuide?.status === 'ready' && !r.thrown),
    sameSkeleton: a.syntax?.kind === b.syntax?.kind && a.syntax?.patternText === b.syntax?.patternText,
    sameTree: JSON.stringify(a.syntax?.tree) === JSON.stringify(b.syntax?.tree),
    vocabularyCount: [va.length, vb.length],
    vocabularyWordJaccard: Number(jaccard(va, vb).toFixed(3)),
    sameMeaningForSharedWords: shared.filter((w: string) => meaningsA.get(w) === (b.learning.vocabulary.find((v: any) => v.word.toLowerCase() === w)?.meaning)).length,
    sharedWords: shared.length,
    translationSource: [a.learning?.translationSource ?? null, b.learning?.translationSource ?? null],
    sameTranslation: a.learning?.translation === b.learning?.translation,
    sameReadingTargets: JSON.stringify(ta) === JSON.stringify(tb),
    readingSteps: [a.readingGuide?.steps?.length ?? 0, b.readingGuide?.steps?.length ?? 0],
    expressions: [a.readingGuide?.expressions?.length ?? 0, b.readingGuide?.expressions?.length ?? 0],
    leaks: [a.leaks?.length ?? 0, b.leaks?.length ?? 0],
    allDoneMs: [Math.round(a.marks?.allDone ?? -1), Math.round(b.marks?.allDone ?? -1)],
  }
}

const summary: Record<string, any> = {}
for (const pair of (arg('pairs') ?? '').split(',').filter(Boolean)) {
  const [name, files] = pair.split('=')
  const [fa, fb] = files.split(':').length === 2 ? files.split(':') : files.split('::')
  const A = load(fa), B = load(fb)
  const cases = [...A.keys()].filter((id) => B.has(id)).map((id) => ({ id, ...compare(A.get(id), B.get(id)) }))
  const n = cases.length
  const sum = (f: (c: any) => number) => cases.reduce((s, c) => s + f(c), 0)
  summary[name] = {
    cases: n,
    totals: {
      completeBoth: sum((c) => Number(c.complete[0] && c.complete[1])),
      sameSkeleton: sum((c) => Number(c.sameSkeleton)), sameTree: sum((c) => Number(c.sameTree)),
      sameTranslation: sum((c) => Number(c.sameTranslation)),
      translationFromPlamo: [sum((c) => Number(c.translationSource[0] === 'translation-model')), sum((c) => Number(c.translationSource[1] === 'translation-model'))],
      sameReadingTargets: sum((c) => Number(c.sameReadingTargets)),
      meanVocabularyWordJaccard: Number((sum((c) => c.vocabularyWordJaccard) / n).toFixed(3)),
      sameMeaningForSharedWords: `${sum((c) => c.sameMeaningForSharedWords)}/${sum((c) => c.sharedWords)}`,
      vocabularyItems: [sum((c) => c.vocabularyCount[0]), sum((c) => c.vocabularyCount[1])],
      readingSteps: [sum((c) => c.readingSteps[0]), sum((c) => c.readingSteps[1])],
      expressions: [sum((c) => c.expressions[0]), sum((c) => c.expressions[1])],
      leaks: [sum((c) => c.leaks[0]), sum((c) => c.leaks[1])],
    },
    cases_: cases,
  }
  console.log(name, JSON.stringify(summary[name].totals))
}
if (arg('out')) writeFileSync(arg('out')!, JSON.stringify(summary, null, 1) + '\n')
