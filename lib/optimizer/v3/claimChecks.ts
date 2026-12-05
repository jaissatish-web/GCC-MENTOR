/** CV-only checks. A denied or unconfirmed fact is not affirmative evidence. */
export function positiveStatements(text: string): string {
  return text.split(/(?<=[.!?])\s+|\n+/).filter(s => !/^\s*(?:no|not|never|without|lacks?|unconfirmed)\s+/i.test(s) && !/\b(?:did|does|have|has|is|was)\s+not\b/i.test(s)).join('\n')
}

/** A narrow grammar match, not a synonym or inferred duty. Treat verify /
 * verified like the same action only when the rest of the phrase stays exact.
 */
export function inflectedDutyEvidence(source: string, term: string): boolean {
  const target = term.toLowerCase().trim().match(/^([a-z]{3,}y) ([a-z0-9][a-z0-9 .&/-]+)$/)
  if (!target || target[2].trim().split(/\s+/).length < 2) return false
  const past = target[1].slice(0, -1) + 'ied'
  const action = new RegExp('^' + past + ' ' + target[2].trim().replace(/[^a-z0-9 -]/g, '\\$&') + '(?=$|[\\s.,;:])')
  return positiveStatements(source).toLowerCase().split(/(?<=[.!?])\s+|\n+/).some(sentence => {
    if (/\b(?:not|never|without|assisted|observed|training|training in|learning|shadowed|planned to|asked to|helped|supported)\b/.test(sentence)) return false
    return sentence.split(/\s+and\s+|;\s*/).some(clause => action.test(clause.trim()))
  })
}

export function cvMeaningIssues(source: string, generated: string): string[] {
  const evidence = positiveStatements(source)
  const claims = positiveStatements(generated)
  const issues: string[] = []
  const leadership = /\b(?:led|lead|leading|managed|managing|supervised|oversaw|directed|headed|spearheaded)\b/i
  if (leadership.test(claims) && !leadership.test(evidence)) issues.push('promoted_involvement')
  const savings = /\b(?:savings|saved|cost reduction|reduced costs|reduced rework)\b/i
  if (savings.test(claims) && !savings.test(evidence)) issues.push('unsupported_savings')
  return issues
}
