// Hand-written JSON Schema mirroring llmReadingGuideSchema. Tree target IDs are supplied
// by the application in the prompt and validated after generation; the model never returns
// offsets or source-label authority.
export const READING_GUIDE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    readingSteps: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          targetId: { type: 'string' },
          guidance: { type: 'string' },
        },
        required: ['targetId', 'guidance'],
        additionalProperties: false,
      },
    },
    expressions: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          text: { type: 'string' },
          pattern: { type: 'string' },
          meaning: { type: 'string' },
          function: { type: 'string' },
        },
        required: ['text', 'pattern', 'meaning', 'function'],
        additionalProperties: false,
      },
    },
  },
  required: ['readingSteps', 'expressions'],
  additionalProperties: false,
} as const

/**
 * Phase 3 final — the request-specific schema: `readingSteps` is an OBJECT with one (optional) key per
 * supplied targetId (value: the Japanese note, or "" when the target needs none). One key per target
 * makes repeated / conflicting notes and invented IDs structurally impossible (Phase 3 measurements:
 * conflicting repeats were dropped whole). The keys are NOT required: requiring every key made the
 * model fill targets with label-only or wrong notes (measured), so a target may still be left out.
 * With no targets the generic array schema is used.
 */
export function readingGuideJsonSchemaFor(targetIds: readonly string[]): Record<string, unknown> {
  if (targetIds.length === 0) return READING_GUIDE_JSON_SCHEMA
  return {
    type: 'object',
    properties: {
      readingSteps: {
        type: 'object',
        properties: Object.fromEntries(targetIds.map((id) => [id, { type: 'string', description: 'Japanese reading note for this target, or "" if it needs none.' }])),
        additionalProperties: false,
      },
      expressions: READING_GUIDE_JSON_SCHEMA.properties.expressions,
    },
    required: ['readingSteps', 'expressions'],
    additionalProperties: false,
  }
}
