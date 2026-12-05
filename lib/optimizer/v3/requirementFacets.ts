import { containsTermRaw, containsTermInSentence } from '../text'
import { positiveStatements } from './claimChecks'

/**
 * Recovery for an analyzer that returns a whole advert list instead of atoms.
 * A recovered facet is evidence to score, never permission to write/confirm a
 * duty. The original scope stays visible as a separate, unscored review row.
 */
export interface RequirementFacet {
  term: string
  kind: string
}

const SPLITTABLE = new Set(['responsibility', 'skill', 'tool', 'equipment', 'domain', 'soft_skill'])
const PROTECTED = /\b(?:or|either|one of|any of|both|at least|at most|minimum|maximum|between|experience of|years?|months?|unless|only if|where applicable|certifi\w*|licen[sc]\w*|degree|diploma|equivalent|including but not limited to)\b/i
const ACTION = /^(?:lead|execute|perform|develop|review|conduct|provide|prepare|configure|troubleshoot|maintain|support|manage|deliver|complete|implement|test|commission|calibrate|inspect|liaise|interfac(?:e|ing)|coordinate|verify|operate|monitor|analyse|analyze|administer|reconcile|validate|oversee|document|plan|use|handle)\b/i
const RESPONSIBLE = /\b(?:lead|led|leading|manage|managed|managing|supervis\w*|overse\w*|direct\w*|own\w*|design\w*|approv\w*|sign[- ]off)\b/i
const ACTION_PREFIX = /^(?:(?:configure|troubleshoot|maintain|operate|use|apply|utilize|implement|support)[\s,;]+(?:and\s+)?){1,5}/i
const EVIDENCE_ACTION = /\b(?:analys\w*|analyz\w*|assess\w*|audit\w*|administer\w*|assembl\w*|assist\w*|author\w*|built|build\w*|calibrat\w*|check\w*|commission\w*|coordinat\w*|conduct\w*|configur\w*|creat\w*|deliver\w*|design\w*|develop\w*|document\w*|draft\w*|execut\w*|facilitat\w*|generat\w*|handl\w*|implement\w*|inspect\w*|investigat\w*|led|lead\w*|maintain\w*|manag\w*|monitor\w*|operat\w*|organiz\w*|participat\w*|perform\w*|prepar\w*|process\w*|record\w*|reconcil\w*|report\w*|review\w*|support\w*|test\w*|track\w*|troublesh\w*|use[ds]?|validat\w*|verif\w*|witness\w*|wrote|writ\w*)\b/i
const WEAK = /\bno\s|\b(?:not|never|without|observed|shadowed|training in|learning|exposure to|planned to|seeking|awareness of|didn't|wasn't|no experience|to be trained)\b/i

// Do not split comma-separated examples inside a balanced parenthesis.
function segments(value: string): string[] {
  // Copied ads sometimes have unmatched parentheses. Work with the punctuation
  // as written but give only balanced pairs power to protect separators.
  const balancedPairs: Array<[number, number]> = []
  const starts: number[] = []
  for (let i = 0; i < value.length; i++) {
    if (value[i] === '(') starts.push(i)
    if (value[i] === ')' && starts.length) balancedPairs.push([starts.pop()!, i])
  }
  const out: string[] = []
  let cursor = 0
  for (const m of value.matchAll(/[,;]|\.\s+(?=[A-Z])|\s+and\s+/gi)) {
    const i = m.index!
    if (balancedPairs.some(([left, right]) => i > left && i < right)) continue
    const before = value.slice(cursor, i)
    const tail = value.slice(i + m[0].length)
    if (m[0].trim().toLowerCase() === 'and' && !/[;,]/.test(value) &&
        !(ACTION.test(before.trim()) && ACTION.test(tail.trim()) && before.trim().split(/\s+/).length >= 3)) continue
    if (m[0].trim().toLowerCase() === 'and' && ACTION.test(tail.trim()) && before.trim().split(/\s+/).length <= 2) continue
    out.push(before)
    cursor = i + m[0].length
  }
  out.push(value.slice(cursor))
  return out
}

export function isBroadRequirement(term:string,kind:string): boolean {
  if (!SPLITTABLE.has(kind)) return false
  const wordCount=term.trim().split(/\s+/).length
  // Hide unsafe all-in-one confirmations, including complex alternatives
  // that the fallback cannot evaluate. Preserve the original for review.
  return wordCount >= 15 && (segments(term).length >= 3 || /[;,]/.test(term) && /\b(?:and|or)\b/i.test(term))
}

export function requirementFacets(term: string, kind: string): RequirementFacet[] {
  if (!SPLITTABLE.has(kind) || term.length > 320 || PROTECTED.test(term) || /\b\d+\s*%|\be\.g\.|\b(?:ISO|IEC|ISA|ASME)\s*\d/i.test(term)) return []
  const duty = kind === 'responsibility'
  const parts = segments(term)
  // Require a real list or two independently worded actions. Two simple
  // conjunctive skill names are handled by the existing exact-list rule.
  if (parts.length < 3 && !(duty && parts.length === 2 && parts.every(x => ACTION.test(x.trim())))) return []
  const result: RequirementFacet[] = []
  for (const raw of parts) {
    let part = raw.trim().replace(/^(?:and|with)\s+/i, '').replace(/^[,.;:]+|[,.;:]+$/g, '').trim()
    if (!duty) part = part.replace(ACTION_PREFIX, '').trim()
    else part = part.replace(/^(?:support|perform|conduct|execute|participate in)\s+/i, '').trim()
    if (!part || ACTION.test(part) && part.split(/\s+/).length === 1) continue
    if (!duty) part = part.replace(/\s+(?:using|such as|for example)\b.*$/i, '').trim()
    // Capture the named test pair as experience with those tests, not an
    // assertion the person was an inspector, approver or lead.
    if (duty && /^FAT\s*\/\s*SAT\s+(?:inspections?|tests?)$/i.test(part)) part = part.split(/\s+(?:inspections?|tests?)$/i)[0]
    // Do not turn a list item that contains alternative platforms, an unknown
    // qualifier, or only half a parenthesis into an independent requirement.
    if (!part || part.length > 90 || part.split(/\s+/).length > 11 || /[()]/.test(part) || (!duty && ACTION.test(part)) || (duty && RESPONSIBLE.test(part))) continue
    if (part.length < 2 || (!duty && !/[\p{L}]{2}/u.test(part))) continue
    if (duty && part.split(/\s+/).length < 2 && !/^(?:[A-Z][A-Z0-9/&-]{2,}|[a-z-]{7,})$/.test(part)) continue
    if (!result.some(x => x.term.toLowerCase() === part.toLowerCase())) result.push({term: part, kind})
  }
  return result.length >= 2 && result.length <= 12 ? result : []
}

/** A scored duty facet needs affirmative work wording, never a title or pure
 * skill list. A fragment cannot authorize a claim about the parent bundle. */
export function recordedFacet(source: string, term: string, duty: boolean): boolean {
  return positiveStatements(source).split(/(?<=[.!?])\s+|[;\n]+/u).some(line => {
    if (WEAK.test(line)) return false
    if (duty && !EVIDENCE_ACTION.test(line)) return false
    return containsTermRaw(line, term) || (duty && containsTermInSentence(line, term, []))
  })
}
