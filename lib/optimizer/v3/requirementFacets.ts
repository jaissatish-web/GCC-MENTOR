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

type AdvertSkill = RequirementFacet & { advert_quote: string; importance: 'must' | 'nice' }

// Scoped vocabulary rather than an uppercase-word detector (which confuses
// vendors, degrees, certificates and abbreviations for tools).
const ADVERT_SKILLS: ReadonlyArray<{ pattern: RegExp; kind: 'tool' | 'skill' }> = [
  { pattern: /\b(?:DCS|distributed control systems?)\b/i, kind: 'tool' },
  { pattern: /\b(?:PLCs?|programmable logic controllers?)\b/i, kind: 'tool' },
  { pattern: /\b(?:ESD|emergency shutdown systems?)\b/i, kind: 'tool' },
  { pattern: /\b(?:F\s*&\s*G systems?|fire (?:and|&) gas systems?)\b/i, kind: 'tool' },
  { pattern: /\b(?:compressor control systems?)\b/i, kind: 'tool' },
  { pattern: /\b(?:vibration monitoring systems?)\b/i, kind: 'tool' },
  { pattern: /\b(?:Yokogawa CENTUM(?: VP)?|ProSafe-RS|Honeywell Experion|Triconex|SAP(?: S\/4HANA)?|Microsoft Excel(?: PivotTables)?|Excel PivotTables|Excel|Power BI|Tableau|QuickBooks|Salesforce|HubSpot|Jira|Asana|Zendesk|Epic (?:EHR|EMR))\b/i, kind: 'tool' },
  { pattern: /\b(?:SQL|Python|AutoCAD|advanced Excel|accounts payable|variance analysis|financial modelling|financial modeling|cycle counting|medication reconciliation|wound care)\b/i, kind: 'skill' },
]

const SKILL_CONTEXT = /\b(?:proficien\w*\s+(?:in|with)|skilled\s+in|knowledge\s+of|(?:experience|familiarity)\s+(?:in|with|of)|hands[- ]on\s+(?:(?:experience|knowledge)\s+(?:with|of|in)\s+)?|(?:configure|operate|maintain|troubleshoot|use|using|utili[sz]e|apply|administer|prepare|perform|conduct|document|reconcile|analy[sz]e)\b)\s*|^\s*(?:technical\s+)?(?:skills|tools|software|systems|platforms)\s*:/i
const EXAMPLE = /\b(?:such as|for example|examples? include|e\.g\.)\s+/i
const SCOPE_GATING = /\b(?:or|either|one of|any of|both|at least|at most|minimum|maximum|years?|months?|unless|only if|where applicable|certifi\w*|licen[sc]\w*|degree|diploma|equivalent|approv\w*|authori[sz]\w*|sign[- ]off|must have all|required together|including but not limited to|not required|not necessary)\b/i

/** Recover named items from explicit advert wording, even when the model has
 * skipped that clause or produced just one mixed responsibility. These are
 * score/review facets only. Protected screening clauses remain whole. */
export function recoverAdvertSkills(jd: string | null): AdvertSkill[] {
  if (!jd) return []
  const result: AdvertSkill[] = []
  const seen = new Map<string, number>()
  let preferred = false
  for (const rawLine of jd.split(/\r?\n/)) {
    const heading = rawLine.trim().replace(/:$/, '')
    if (/^(?:preferred (?:qualifications|skills)|desirable (?:qualifications|skills)|nice to have)$/i.test(heading)) preferred = true
    else if (/^(?:minimum qualifications|required (?:qualifications|skills)|qualifications|responsibilities|requirements|key responsibilities)$/i.test(heading)) preferred = false
    for (const clause of rawLine.split(/;|(?<=[.!?])\s+(?=[A-Z])/)) {
      const line = clause.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, '').trim()
      if (!line || line.length > 320 || SCOPE_GATING.test(line)) continue
      // A brand in a parenthetical example does not become a mandatory skill.
      const [substantive, ...examples] = line.replace(/\([^()]*\)/g, ' ').split(EXAMPLE)
      // With a dangling "such as CCC, Vibration Monitoring System" only
      // re-enter on a comma-delimited generic equipment class, not a brand
      // that might still belong to the example list.
      const independentEquipment = examples.flatMap(part => part.split(',').slice(1).map(item => item.trim())
        .filter(item => /^(?:and\s+)?(?:compressor control systems?|vibration monitoring systems?)[.!]?$/i.test(item))).join(', ')
      if (!SKILL_CONTEXT.test(substantive)) continue
      const importance = preferred || /\b(?:preferred|desirable|a plus|nice to have)\b/i.test(line) ? 'nice' : 'must'
      const found = ADVERT_SKILLS.flatMap(({ pattern, kind }) =>
        [...(substantive + ', ' + independentEquipment).matchAll(new RegExp(pattern.source, 'gi'))].map(match => ({ term: match[0], kind })))
      // Tool labels explicitly name their contents; recover unfamiliar vendor
      // names too, but only from a short list with no extra prose.
      const labeled = substantive.match(/^\s*(?:tools|software|platforms)\s*:\s*(.*?)\s*[.]?$/i)?.[1]
      if (labeled) {
        const items = labeled.split(/\s*,\s*|\s+(?:and|&)\s+/i).map(item => item.replace(/^and\s+/i, '').trim()).filter(Boolean)
        if (items.length <= 8 && items.every(item => /^(?:[A-Z0-9][\w.+#/-]{1,19})(?: [A-Z0-9][\w.+#/-]{0,19}){0,3}$/.test(item))) {
          for (const term of items) {
            if (!found.some(atom => atom.term.toLowerCase() === term.toLowerCase())) found.push({ term, kind: 'tool' })
          }
        }
      }
      for (const { term, kind } of found) {
        const key = term.toLowerCase()
        const index = seen.get(key)
        if (index !== undefined && (result[index].importance === 'must' || importance === 'nice')) continue
        const row = { term, kind, advert_quote: line, importance } satisfies AdvertSkill
        if (index !== undefined) result[index] = row
        else if (result.length < 18) { seen.set(key,result.length); result.push(row) }
      }
    }
  }
  return result
}

/** A scored duty facet needs affirmative work wording, never a title or pure
 * skill list. A fragment cannot authorize a claim about the parent bundle. */
export function recordedFacetQuote(source: string, term: string, duty: boolean): string | null {
  return positiveStatements(source).split(/(?<=[.!?])\s+|[;\n]+/u).find(line => {
    if (WEAK.test(line) || NEGATED.test(line) || /^(?:the\s+)?(?:client|vendor|subcontractor|contractor|supplier|team)\s+(?:us\w*|operat\w*|appl\w*|configur\w*|maintain\w*)\b/i.test(line.trim())) return false
    if (duty && !EVIDENCE_ACTION.test(line)) return false
    return containsTermRaw(line, term) || (duty && containsTermInSentence(line, term, []))
  })?.trim() ?? null
}
export function recordedFacet(source: string, term: string, duty: boolean): boolean {
  return Boolean(recordedFacetQuote(source, term, duty))
}

/*
 * Narrow equivalences verified against the candidate's exact sentence.
 * The advert can suggest an action, but never supplies the action or authority.
 * Keep this list bounded; avoid acronym generation, especially for short terms.
 */
const SCOPE = /\b(?:approv\w*|authori[sz]\w*|sign(?:ed|ing)?[- ]off|lead|led|leading|manag\w*|supervis\w*|overse\w*|oversaw|own\w*|independent(?:ly)?|certif\w*)\b/i
const NEGATED = /\b(?:no|without|not|never|cannot|denied|lacks?|unconfirmed|didn['’]?t|doesn['’]?t|wasn['’]?t|weren['’]?t|hasn['’]?t|haven['’]?t|couldn['’]?t|can['’]?t)\b/i
const INDIRECT = /\b(?:observ\w*|shadow\w*|awareness|exposure|training|learning|planning to|planned to|asked to|ready to|intended to|seeking|familiarity)\b/i
const ASSISTED = /\b(?:assist\w*|help\w*|support\w*|aid\w*|participat\w*|coordinat\w*|observ\w*|shadow\w*)\b/i
const EHR = /\b(?:ehr|electronic health records?)\b/i
const SBAR = /\b(?:sbar|situation background assessment recommendation)\b/i
const WPS = /\b(?:wps|welding procedure specifications?)\b/i
const PQR = /\b(?:pqr|procedure qualification records?)\b/i
const HYDRO = /\b(?:hydro[- ]?tests?|hydro[- ]?testing|hydrostatic tests?|hydrostatic testing)\b/i
const FAT = /\b(?:fat|factory acceptance tests?|factory acceptance testing)\b/i
const SAT = /\b(?:sat|site acceptance tests?|site acceptance testing)\b/i
const NCR = /\b(?:ncrs?|non[- ]?conform(?:ance|ity) reports?)\b/i
const HANDOVER_DOC = /\b(?:turnover dossiers?|handover (?:dossiers?|documentation|records?|packs?)|turnover (?:documentation|records?|packs?))\b/i
const PIVOT = /\b(?:pivot\s*tables?)\b/i
const ACCRUAL = /\baccruals?\b/i
const INSTRUMENT = /\b(?:instruments?|transmitters?)\b/i
const CALIBRATION = /\bcalibrat\w*\b/i
const USE = /\b(?:us(?:e|ed|ing)|log(?:ged|ging)|record\w*|document\w*|chart\w*|enter\w*|maintain\w*|updat\w*)\b/i
const DOC = /\b(?:document\w*|record\w*|log(?:ged|ging)|chart\w*|enter\w*|prepar\w*|compil\w*|wrote|writ\w*)\b/i
const REVIEW = /\breview(?:ed|ing)?\b/i
const WITNESS = /\bwitness(?:ed|ing)?\b/i
const EXECUTE = /\b(?:perform\w*|conduct\w*|execut\w*|carry out|carried out|complet\w*)\b/i
const normEvidence = (text: string) => text.replace(/[,;/:()\-–—]/g, ' ').replace(/\s+/g, ' ').trim()
const hasBothTests = (line: string) => FAT.test(line) && SAT.test(line)
const hasReviewPair = (line: string) => WPS.test(line) && PQR.test(line)

type EvidenceRule = { term: RegExp; recorded: (line: string, duty: boolean) => boolean }
const DIRECT_RULES: EvidenceRule[] = [
  {
    term: /^(?:(?:resolve|close|close out|clear|complete) )?punch lists?(?: (?:close out|closeout|resolution|closure))?$/i,
    recorded: (line, duty) => /\bpunch[ -]lists?\b/i.test(line) &&
      (!duty || /\b(?:resolv\w*|closed|clos(?:e|ing) out|clear(?:ed|ing)|close[ -]?out|closure)\b/i.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:perform|conduct|execute|complete|carry out) )?pre commission(?:ing)?(?: (?:activities|work))?$/i,
    recorded: (line, duty) => /\bpre[ -]commissioning\b/i.test(line) &&
      (!duty || EXECUTE.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:conduct|perform|complete|execute) )?site inspections?$/i,
    recorded: (line, duty) => /\bsite inspections?\b/i.test(line) &&
      (!duty || EXECUTE.test(line) && !ASSISTED.test(line) && !/\b(?:reviewed|logged|reports?|records?)\b/i.test(line)),
  },
  {
    term: /^(?:(?:experience with|perform|conduct) )?(?:piping fabrication inspections?|inspect(?:ion of)? (?:fabricated piping|piping fabrication))$/i,
    recorded: (line, duty) => /\bpip(?:e|ing)\b/i.test(line) && /\bfabricat\w*\b/i.test(line) &&
      (!duty || /\b(?:inspected|inspect(?:s|ing)?|conducted inspections?|performed inspections?)\b/i.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:use|maintain|work with|document in|record in|chart in) )?(?:ehr|electronic health records?)(?: (?:use|documentation|charting))?$/i,
    recorded: (line, duty) => EHR.test(line) && (!duty || USE.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:use|document|record|log|conduct|provide) )?(?:sbar|situation background assessment recommendation)(?: (?:documentation|handovers?|hand offs?|handoffs?|communication))?$/i,
    recorded: (line, duty) => SBAR.test(line) && (!duty || /\b(?:handovers?|hand offs?|handoffs?)\b/i.test(line) && (DOC.test(line) || EXECUTE.test(line) || /\b(?:gave|giv\w*|provid\w*)\b/i.test(line)) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:review) )?(?:wps (?:and )?pqr|welding procedure specifications? (?:and )?procedure qualification records?)(?: (?:pack|packs|review))?$/i,
    recorded: (line, duty) => hasReviewPair(line) && (!duty || REVIEW.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:witness|participate in) )?(?:hydro ?tests?|hydro ?testing|hydrostatic tests?|hydrostatic testing)(?: (?:witness|witnessing|witness participation))?$/i,
    recorded: (line, duty) => HYDRO.test(line) &&
      (!duty || (WITNESS.test(line) || EXECUTE.test(line)) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:support(?: for)?|participate in|perform|conduct|execute|witness) )?(?:fat (?:and )?sat|factory (?:and site acceptance tests?|acceptance tests? (?:and )?site acceptance tests?))(?: (?:testing|tests?|support|participation|witnessing))?$/i,
    recorded: (line, duty) => hasBothTests(line) && (!duty || EVIDENCE_ACTION.test(line)),
  },
  {
    term: /^(?:(?:write|prepare|log|track|document) )?(?:ncrs?|non conform(?:ance|ity) reports?|nonconform(?:ance|ity) reports?)$/i,
    recorded: (line, duty) => NCR.test(line) && (!duty || DOC.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:prepare|compile|document) )?(?:system |site )?(?:turnover dossiers?|handover (?:dossiers?|documentation|records?|packs?)|turnover (?:documentation|records?|packs?))$/i,
    recorded: (line, duty) => HANDOVER_DOC.test(line) && (!duty || DOC.test(line) && !ASSISTED.test(line)),
  },
  {
    term: /^(?:(?:use|report using|report with) )?(?:excel|microsoft excel) pivot ?tables?(?: (?:reports?|reporting|usage))?$/i,
    recorded: (line, duty) => /\bexcel\b/i.test(line) && PIVOT.test(line) && (!duty || USE.test(line) || /\breport\w*\b/i.test(line)),
  },
  {
    term: /^(?:(?:support|assist with|prepare|use) )?(?:month end )?accruals?(?: (?:support|schedules?))?$/i,
    recorded: (line, duty) => ACCRUAL.test(line) && (!duty || /\bschedules?\b/i.test(line) && EVIDENCE_ACTION.test(line) || /\bsupport\w*\b/i.test(line)),
  },
  {
    term: /^(?:(?:perform|conduct) )?(?:(?:instrument|transmitter) calibration|calibrate (?:instruments?|transmitters?)|calibration of (?:instruments?|transmitters?))$/i,
    recorded: (line, duty) => INSTRUMENT.test(line) && CALIBRATION.test(line) &&
      !ASSISTED.test(line) && !/\b(?:records?|certificates?|paperwork|reports?)\b/i.test(line) &&
      (!duty || /\bcalibrat(?:ed|ing|e)\b/i.test(line) || EXECUTE.test(line)),
  },
]

const directRule = (term: string) => DIRECT_RULES.find(rule => rule.term.test(normEvidence(term)))
/** A different level of involvement can help the applicant review the gap,
 * but must not be scored as proof or offered for automatic insertion. */
export function relatedRequirementQuote(source: string, term: string): string | null {
  if (!/^(?:resolve|close|close out|clear|complete) punch lists?$/i.test(normEvidence(term))) return null
  return source.split(/(?<=[.!?])\s+|[;\n]/u).find(line =>
    /\bpunch[ -]lists?\b/i.test(line) && /\b(?:resolv\w*|close(?:[ -]?out|d)|closure|clear\w*)\b/i.test(line) &&
    ASSISTED.test(line) && !NEGATED.test(line) && !INDIRECT.test(line))?.trim() ?? null
}
export const controlledRequirementEvidence = (term: string) => Boolean(directRule(term)) || SCOPE.test(term) ||
  /\b(?:(?:review\w*|approv\w*) .{0,40}(?:wps|pqr)|(?:hydro(?:static)? test|hydrotest).{0,20}(?:witness|perform|conduct)|(?:perform|conduct|witness) .{0,20}(?:fat|sat))\b/i.test(normEvidence(term))

/** Source sentence supporting a requirement without promoting involvement. */
export function directRequirementQuote(source: string, term: string, duty: boolean): string | null {
  const target = normEvidence(term)
  const rule = directRule(target)
  const authority = SCOPE.test(target)
  const clauses = source.split(/(?<=[.!?])\s+|[;\n]+/u).flatMap(sentence => {
    // Keep negation in scope; split only affirmative actions ("prepared dossiers
    // and supported FAT/SAT"), never a compound object ("FAT and SAT").
    if (NEGATED.test(sentence)) return [sentence]
    const pieces = sentence.split(/(?:,\s*|\s+and\s+)(?=(?:assisted|authori[sz]ed|approved|calibrated|commissioned|completed|conducted|coordinated|documented|executed|led|logged|monitored|performed|prepared|recorded|reviewed|supported|tested|used|verified|witnessed)\b)/i)
    return [sentence, ...pieces.filter(piece => piece!==sentence)]
  })
  for (const clause of clauses) {
    const line = normEvidence(clause)
    if (!line || NEGATED.test(line) || INDIRECT.test(line)) continue
    if (authority && (ASSISTED.test(line) || !SCOPE.test(line) || !containsTermRaw(line, target))) continue
    // “Witnessed” is not “conducted”; “supported testing” is neither.
    if (/\bwitness(?:ing)?\b/i.test(target) && !WITNESS.test(line)) continue
    if (/\b(?:perform|conduct|execute)\b/i.test(target) && (!EXECUTE.test(line) || ASSISTED.test(line))) continue
    if (/\breview\b/i.test(target) && (!REVIEW.test(line) || ASSISTED.test(line))) continue
    if (/\b(?:write|prepare)\b/i.test(target) && NCR.test(target) && !/\b(?:prepared|written|wrote|authored)\b/i.test(line)) continue
    if (rule && rule.recorded(line, duty)) return clause.trim()
    if (!rule && (containsTermRaw(line, target) || duty && containsTermInSentence(line, target))
      && (!duty || EVIDENCE_ACTION.test(line))) return clause.trim()
  }
  return null
}

export const directRequirementEvidence = (source: string, term: string, duty: boolean) => directRequirementQuote(source, term, duty) !== null
export const affirmativeScopeEvidence = (text: string | null) => Boolean(text && !NEGATED.test(text) && !INDIRECT.test(text))
