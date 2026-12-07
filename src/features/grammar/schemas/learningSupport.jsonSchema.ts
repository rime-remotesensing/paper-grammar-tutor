/** Phase 3A — structured-output schema of the learning-support call (vocabulary + translation). */
export const LEARNING_SUPPORT_JSON_SCHEMA = {
  type: 'object',
  properties: {
    vocabulary: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: {
            type: 'string',
            description: 'Exact source substring for one useful lexical item or established multiword technical term; never a clause or surrounding syntax.',
          },
          contextualMeaning: {
            type: 'string',
            description: 'Short contextual meaning in Japanese.',
          },
          kind: {
            type: 'string',
            enum: ['technicalTerm', 'idiom', 'general'],
            description: 'technicalTerm: field-specific term or technical compound; idiom: fixed multiword expression; general: ordinary academic word.',
          },
        },
        required: ['word', 'contextualMeaning', 'kind'],
        additionalProperties: false,
      },
    },
    referenceTranslation: { anyOf: [{ type: 'string' }, { type: 'null' }] },
  },
  required: ['vocabulary', 'referenceTranslation'],
  additionalProperties: false,
} as const
