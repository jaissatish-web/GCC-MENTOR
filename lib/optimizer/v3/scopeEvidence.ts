import type { CareerProfileFull } from '@/types/careerProfile'

export function isWorkStatusRequirement(term: string): boolean {
  if (!/\b(?:iqama|transferable visa|visa (?:status|sponsorship)|work authori[sz]ation|right to work|residen(?:ce|cy) permit|work permit|willing(?:ness)? to relocate)\b/i.test(term)) return false
  // An HR officer can coordinate the paperwork without personally needing
  // work sponsorship. Keep service/duty wording out of candidate eligibility.
  if (/^\s*(?:(?:must|will|should|ability to|responsible for)\s+)?(?:coordinat\w*|manag\w*|prepar\w*|process(?:ing)?(?!\s+requires)|review\w*|handl\w*|arrang\w*|facilitat\w*|track\w*|assist\w*|support\w*|administer\w*|verif\w*|issu\w*)\b/i.test(term) ||
      /\b(?:paperwork|applications?|records?|renewals?) (?:for|of) (?:new hires?|employees?|staff|workers?|candidates?)\b/i.test(term)) return false
  return true
}

export function workStatusEvidence(profile: CareerProfileFull, term: string): string | null {
  if (!isWorkStatusRequirement(term)) return null
  const mention = (profile.professional_summary ?? '').split(/(?<=[.!?])\s+|[;\n]/u)
    .map(line => line.trim()).find(line => /\b(?:iqama|visa|residen(?:ce|cy) permit|work permit)\b/i.test(line) && !/\b(?:no|not|never|expired|without)\b/i.test(line))
  return profile.visa_status?.trim() || mention || null
}

const OPERATOR_NAMES = /\b(?:Saudi Aramco|Aramco|ADNOC|QatarEnergy|Qatar Energy|PDO|Petroleum Development Oman|Kuwait Oil Company|KOC)\b/gi
const PROJECT_CTX = /\b(?:projects?|sites?|facilit(?:y|ies)|plants?|assets?|assignments?)\b/i
const OPERATOR_BRIDGE = /\b(?:for|with|at|client\s*:|operator\s*:)\s*$/i
const NO_DELIVERY = /\b(?:no|not|never|without|standards?|specifications?|familiar\w*|training|exposure|knowledge|certifi\w*|approved by|proposals?|bids?|tenders?|references?|requirements?)\b/i
const DELIVERY = /\b(?:worked|delivered|performed|executed|commissioned|installed|inspected|maintained|operated|completed|assigned|seconded|deployed|supported|managed|led|conducted|site team|project team)\b/i

function names(term: string): string[] {
  const known = [...term.matchAll(OPERATOR_NAMES)].map(m => m[0].toLowerCase().replace(/^saudi\s+/, '').replace(/\s+/g,''))
  if (known.length) return [...new Set(known)]
  const custom = term.match(/\b(?:project|site|facility|plant|asset)(?:s)?\s+(?:for|with|at)\s+([A-Z][\w&-]*(?: [A-Z][\w&-]*){0,4})(?=\s+(?:operator|projects?|experience)|[.,;()]|$)/)?.[1]
  const leading = term.match(/\b((?:[A-Z][a-z][\w&-]* ?){1,4})\s+(?:(?:oil[ &]+gas|operator)\s+)?(?:projects?|sites?|facilities)\b/)?.[1].trim()
  return custom || leading ? [(custom ?? leading!).toLowerCase().replace(/\s+/g,'')] : []
}

export function operatorScope(term: string): string[] | null {
  if (!PROJECT_CTX.test(term) || NO_DELIVERY.test(term) || !/\b(?:experience|projects?|sites?|facilit(?:y|ies)|plants?)\b/i.test(term)) return null
  const ids = names(term)
  if (ids.length) return !/\band\b/i.test(term) || ids.length === 1 ? ids : null
  return /\b(?:direct (?:oil(?: and| &)? gas )?operator|operator[- ](?:side|client|led|projects?))\b/i.test(term) ? ['@operator'] : null
}

export function operatorProjectQuote(source: string, operators: readonly string[]): string | null {
  for (const line of source.split(/(?<=[.!?])\s+|[;\n]/u)) {
    if (!PROJECT_CTX.test(line) || !DELIVERY.test(line) || NO_DELIVERY.test(line)) continue
    if (operators.includes('@operator') && /\b(?:for|at|client\s*:)\s+(?:the |an? )?(?:oil(?: and| &)? gas )?operator\b|\boperator[- ](?:led|side) (?:projects?|sites?)\b/i.test(line)) return line.trim()
    const compact = line.toLowerCase().replace(/\s+/g,'')
    if (!operators.some(name => compact.includes(name))) continue
    if ([...line.matchAll(/\b(?:for|with|at|client\s*:|operator\s*:)\s*([\p{L}][\p{L}\d&-]*(?:[ \t]+[\p{L}][\p{L}\d&-]*){0,4})/giu)].some(m =>
      operators.some(name => m[1].toLowerCase().replace(/^saudi\s+/, '').replace(/\s+/g,'').startsWith(name) &&
        new RegExp('^(?:saudi\\s+)?' + name.split('').map(char=>char.replace(/[^\w]/g,'\\$&')).join('\\s*') + '(?:\\b|$)','i').test(m[1]))) ||
      [...line.matchAll(OPERATOR_NAMES)].some(m => operators.includes(m[0].toLowerCase().replace(/^saudi\s+/,'').replace(/\s+/g,'')) &&
        (OPERATOR_BRIDGE.test(line.slice(0,m.index)) || /^\s+(?:(?:\w+[- ]?){0,4})?(?:projects?|sites?|facilit(?:y|ies))\b/i.test(line.slice(m.index!+m[0].length))))) return line.trim()
  }
  return null
}
