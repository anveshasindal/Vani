export const DEFAULT_CLARIFICATION_PROMPT =
  'Please tell me more — are you asking about ration card, pension, housing, or health insurance?';

/**
 * Builds the deterministic English scheme reply string per VANI_PRD.md Section 7 Phase 4.
 * @param {object} scheme
 * @param {object} [entities]
 * @returns {string}
 */
export function buildReply(scheme, entities = {}) {
  if (!scheme || !scheme.name) {
    return DEFAULT_CLARIFICATION_PROMPT;
  }

  const docs = Array.isArray(scheme.requiredDocuments)
    ? scheme.requiredDocuments
        .map((doc) => doc?.displayName?.trim())
        .filter(Boolean)
        .join(', ')
    : '';

  const summary = typeof scheme.applicationProcessSummary === 'string'
    ? scheme.applicationProcessSummary.trim()
    : '';

  const prefix =
    entities?.state && typeof entities.state === 'string' && entities.state.trim()
      ? `For ${scheme.name} in ${entities.state.trim()}`
      : `For ${scheme.name}`;

  if (docs && summary) {
    return `${prefix}, you need: ${docs}. ${summary}`;
  }
  if (docs) {
    return `${prefix}, you need: ${docs}.`;
  }
  return summary ? `${prefix}: ${summary}` : prefix;
}

/**
 * Builds the clarification prompt for UNKNOWN or low-confidence utterances (Section 4.5.3).
 * @param {string[]} [candidateCategories]
 * @returns {string}
 */
export function buildClarificationReply(candidateCategories) {
  if (!Array.isArray(candidateCategories) || candidateCategories.length === 0) {
    return DEFAULT_CLARIFICATION_PROMPT;
  }

  const cleaned = candidateCategories
    .map((item) => (typeof item === 'string' ? item.trim() : ''))
    .filter(Boolean);

  if (cleaned.length === 0) {
    return DEFAULT_CLARIFICATION_PROMPT;
  }
  if (cleaned.length === 1) {
    return `Please tell me more — are you asking about ${cleaned[0]}?`;
  }

  const last = cleaned[cleaned.length - 1];
  const leading = cleaned.slice(0, -1).join(', ');
  return `Please tell me more — are you asking about ${leading}, or ${last}?`;
}

export const responseComposer = Object.freeze({
  buildReply,
  buildClarificationReply,
});
