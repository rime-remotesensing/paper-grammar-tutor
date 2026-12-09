/**
 * Phase 6.1 — line-end hyphens and typographic ligatures of PDF text.
 *
 * A hyphen at the end of a printed line (or of a page) is either a word broken for typesetting
 * ("rep-" / "resentations") or the hyphen of a compound that happens to fall at the line end
 * ("best-" / "performing" — LaTeX prefers to break a compound at its own hyphen). The printed
 * text alone cannot tell them apart, so the decision uses evidence, in this order:
 *  1. a part that is not purely alphabetic ("152-" / "layer", "CIFAR-" / "10"): keep — digits
 *     and symbols are never syllables of one word;
 *  2. the paper itself: the joined word written elsewhere in the document → join; the hyphenated
 *     form written elsewhere inside a line → keep;
 *  3. an English word list (SCOWL via wordlist-english, loaded on first use): the joined word
 *     is a word → join; otherwise keep.
 * Without a lexicon (no document yet) a broken word is joined, the pre-Phase-6 behaviour.
 * The result stays editable in the English editor; nothing here rewrites a word.
 */

export interface HyphenationLexicon {
  /** Lower-cased words (and within-line hyphenated words) written in the document. */
  documentWords: ReadonlySet<string>
  /** Lower-cased English words; empty until the word list has loaded. */
  dictionary: ReadonlySet<string>
}

const ALPHA = /^\p{L}+$/u

export function decideLineEndHyphen(left: string, right: string, lexicon?: HyphenationLexicon | null): 'join' | 'keep' {
  if (!ALPHA.test(left) || !ALPHA.test(right)) return 'keep'
  if (!lexicon) return 'join'
  const joined = (left + right).toLowerCase()
  const hyphenated = `${left}-${right}`.toLowerCase()
  if (lexicon.documentWords.has(joined)) return 'join'
  if (lexicon.documentWords.has(hyphenated)) return 'keep'
  if (lexicon.dictionary.has(joined)) return 'join'
  // a plural / third-person form of a known word ("subprob-lems": the paper writes "subproblem")
  const stems = [joined.replace(/es$/, ''), joined.replace(/s$/, '')].filter((s) => s !== joined && s.length > 2)
  if (stems.some((s) => lexicon.documentWords.has(s) || lexicon.dictionary.has(s))) return 'join'
  return lexicon.dictionary.size > 0 ? 'keep' : 'join'
}

/** Words of a document's text, for `HyphenationLexicon.documentWords`: every word written inside
 * a line, hyphenated compounds both whole and as their parts' join candidates are NOT derived
 * (only what is printed counts as evidence). Line-final fragments ("rep-") are left out. */
export function documentWordsOf(lines: readonly string[]): Set<string> {
  const words = new Set<string>()
  for (const raw of lines) {
    const line = replaceLigatures(raw)
    for (const m of line.matchAll(/\p{L}+(?:-\p{L}+)*/gu)) {
      const end = (m.index ?? 0) + m[0].length
      // a word cut by the line end ("rep-") is a fragment, not evidence
      if (line.slice(end).trimEnd() === '-' ) continue
      const word = m[0].toLowerCase()
      words.add(word)
    }
  }
  return words
}

const LIGATURES: Record<string, string> = { 'ﬀ': 'ff', 'ﬁ': 'fi', 'ﬂ': 'fl', 'ﬃ': 'ffi', 'ﬄ': 'ffl', 'ﬅ': 'st', 'ﬆ': 'st' }

/** Typographic ligature code points (U+FB00–FB06) as the letters they stand for ("classiﬁcation"
 * → "classification"); nothing else is touched (math letters, quotes and dashes stay as printed). */
export function replaceLigatures(text: string): string {
  return text.replace(/[ﬀ-ﬆ]/g, (c) => LIGATURES[c] ?? c)
}

let dictionaryPromise: Promise<Set<string>> | null = null

/** The English word list (loaded once, lazily: a separate chunk of ~1.4 MB of JSON). */
export function loadEnglishDictionary(): Promise<Set<string>> {
  dictionaryPromise ??= Promise.all([
    import('wordlist-english/english-words-10.json'),
    import('wordlist-english/english-words-20.json'),
    import('wordlist-english/english-words-35.json'),
    import('wordlist-english/english-words-40.json'),
    import('wordlist-english/english-words-50.json'),
    import('wordlist-english/english-words-55.json'),
    import('wordlist-english/english-words-60.json'),
    import('wordlist-english/english-words-70.json'),
    import('wordlist-english/american-words-70.json'),
    import('wordlist-english/american-words-60.json'),
    import('wordlist-english/american-words-50.json'),
    import('wordlist-english/american-words-35.json'),
    import('wordlist-english/british-words-70.json'),
    import('wordlist-english/british-words-60.json'),
    import('wordlist-english/british-words-50.json'),
    import('wordlist-english/british-words-35.json'),
  ]).then((lists) => new Set(lists.flatMap((l) => (l.default as string[]).map((w) => w.toLowerCase()))))
    .catch(() => new Set<string>())
  return dictionaryPromise
}
