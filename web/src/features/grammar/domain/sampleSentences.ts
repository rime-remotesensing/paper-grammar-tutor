import sampleDataset from '../data/sampleSentences.json'

/** The bundled evaluation sentences (data/sampleSentences.json), offered as examples to analyze:
 * the "評価文から選択" menu, and Text mode's list before the first analysis. */
export interface SampleSentence {
  id: string
  text: string
  tags: string[]
}

export const SAMPLE_SENTENCES = sampleDataset.sentences as SampleSentence[]
