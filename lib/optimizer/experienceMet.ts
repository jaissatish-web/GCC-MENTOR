import type { CareerProfileFull } from '@/types/careerProfile'
import { workDurationAssessment } from '@/lib/experienceYears'
import { gccCountryFromLocation } from '@/lib/jobMatch/gccLocation'
import { entrySourceText } from './evidence'
import { containsTermRaw, coversContentStems } from './text'
import { positiveStatements } from './v3/claimChecks'
import { controlledRequirementEvidence, directRequirementEvidence } from './v3/requirementFacets'

// The words of an experience requirement that are not WHAT experience it asks for.
const EXPERIENCE_FILLER =
  /\b(\d+\s*\+?|minimum|min|at least|over|more than|plus|years?|yrs?|of|in|within|experience|experienced|relevant|proven|post|qualification|work|working|hands|on|similar|role|roles|field|the|a|an|and|or|with)\b/gi

const YEAR_WORDS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const YEAR_WORD_PATTERN = new RegExp(`\\b(${YEAR_WORDS.join('|')})(?=\\s*(?:(?:to|[-–—])\\s*(?:\\d{1,2}|${YEAR_WORDS.join('|')})\\s*)?(?:\\+\\s*)?(?:years?|yrs?)\\b)`, 'gi')
const AUTHORITY_TITLE = /\b(?:supervisor|superintendent|manager|team lead|team leader|lead (?:engineer|inspector|technician|coordinator|operator)|head of)\b/i
const PEOPLE_ACTION = /\b(?:led|lead(?:s|ing)?|supervis(?:e[ds]?|ing)|manag(?:e[ds]?|ing)|direct(?:ed|ing)?|oversaw|overse(?:es?|eing))\s+(?:(?:a|an|the|teams? of|groups? of|crew of|up to|\d+|one|two|three|four|five|six|seven|eight|nine|ten|junior|senior|technical|inventory|warehouse|logistics|field|site|project|cross-functional)\s+){0,8}(?:teams?|crews?|staff|associates?|employees?|engineers?|inspectors?|technicians?|operators?|personnel|workers?)\b/i
const LEADERSHIP_CORE = /^(?:leadership|(?:team|people) (?:leadership|management|supervision)|(?:leading|managing|supervising|lead|manage|supervise) (?:teams?|staff|people|employees|crews|personnel))$/i
const WAREHOUSE_ROLE = /\b(?:warehouse|warehousing|distribution cent(?:re|er)|fulfil[l]?ment cent(?:re|er))\b/i
const INVENTORY_ROLE = /\b(?:inventory (?:clerk|controller|coordinator|associate|supervisor)|stock (?:clerk|controller)|storekeeper|stores? (?:clerk|keeper|controller))\b/i
const WAREHOUSE_DUTIES = [/\binbound receipts?\b|\bgoods receiv(?:ing|ed)\b/i, /\bbin checks?\b|\bbin locations?\b|\bput[ -]?away\b/i, /\bshort picks?\b|\bpick(?:ed|ing)? orders?\b/i, /\bwarehouse management system\b|\bWMS\b/i]
const LOGISTICS_ROLE = /\b(?:logistics|freight|transport (?:planner|coordinator|dispatcher|supervisor|manager)|shipping (?:clerk|coordinator|supervisor|manager))\b/i
const OIL_GAS_SITE = /\b(?:oil\s*(?:and|&|\/)\s*gas|o&g|gas processing (?:plants?|facilit(?:y|ies))|(?:onshore|offshore|natural) gas (?:plants?|facilit(?:y|ies)|processing)|(?:crude oil|petroleum) refiner(?:y|ies))\b/i
const WEAK_EXPERIENCE = /\b(?:not|never|without|observed|shadowed|training|learning|exposure to|planned to|seeking|no experience|assisted|helped|supported)\b/i

function datedRoleEvidence(role: CareerProfileFull['work_experience'][number], core: string): { proven: boolean; possible: boolean } {
  const title = positiveStatements(role.role ?? '')
  const dutyLines = [role.description ?? '', ...(role.highlights ?? [])].flatMap(line =>
    positiveStatements(line).split(/(?<=[.!?])\s+|[;\n]+/u).filter(statement => !WEAK_EXPERIENCE.test(statement)))
  if (LEADERSHIP_CORE.test(core)) {
    const peopleDuty = dutyLines.some(line => PEOPLE_ACTION.test(line))
    // An isolated leadership bullet cannot date the whole assignment.
    return { proven: peopleDuty && AUTHORITY_TITLE.test(title), possible: peopleDuty || AUTHORITY_TITLE.test(title) }
  }
  if (/^(?:(?:warehouse|warehousing|logistics)(?:\s*[/&-]?\s*)){1,2}$/i.test(core)) {
    const writtenWarehouse = WAREHOUSE_ROLE.test(title) || (INVENTORY_ROLE.test(title) && WAREHOUSE_DUTIES.filter(pattern => dutyLines.some(line => pattern.test(line))).length >= 2)
    const writtenLogistics = LOGISTICS_ROLE.test(title)
    const provesWarehouse = /warehous/i.test(core) && writtenWarehouse
    const provesLogistics = /logistics/i.test(core) && writtenLogistics
    return { proven: provesWarehouse || provesLogistics, possible: provesWarehouse || provesLogistics }
  }
  if (/^oil\s*(?:&|\/)?\s*gas$/i.test(core)) {
    const recorded = [title, ...dutyLines].some(line => OIL_GAS_SITE.test(line))
    return { proven: recorded, possible: recorded }
  }
  // Evidence must live in one affirmative clause in this role; neither the
  // employer name nor the candidate's unrelated jobs can date this duty.
  const recorded = controlledRequirementEvidence(core)
    ? dutyLines.some(line => directRequirementEvidence(line, core, true))
    : [title, ...dutyLines].some(line => containsTermRaw(line, core) || coversContentStems(core, line))
  return { proven: recorded, possible: recorded }
}

/**
 * Is an experience requirement met? (2026-10-03, live audit.) The analysis
 * used to compare only TOTAL years with the number in the term, so a term with
 * no number — "ICU experience", "Gulf experience" — was always "missing", for an
 * ICU nurse working in Bahrain too. That wrong gap reached the job check, the
 * CV writer, the cover letter, Q&A and the mock interview's "not in your CV".
 *
 * Now the kind of experience is read from the term ("ICU", "Gulf", "UAE",
 * "hospital"), the roles that show it are found — Gulf and country terms by the
 * role's own location, others by the role's own words or employer — and only
 * THOSE roles' years are counted. No kind named ("5+ years") = the whole career.
 */
export function experienceRequirementMet(
  profile: Pick<CareerProfileFull, 'work_experience'>,
  term: string,
  now: Date = new Date(),
  evidenceVersion?: 1,
): { ok: boolean | null; status: 'met' | 'unmet' | 'unknown'; years: number | null; need: number | null; core: string; minimumYears: number | null; maximumYears: number | null; scopeUnconfirmed?: boolean } {
  if (evidenceVersion === 1) term = term.replace(YEAR_WORD_PATTERN, word => String(YEAR_WORDS.indexOf(word.toLowerCase()) + 1))
  const thresholds = term.match(evidenceVersion === 1 ? /\b(?:\d{1,2}\s*(?:to|[-–—])\s*)?\d{1,2}\s*\+?\s*(?:years?|yrs?)\b/gi : /\b\d{1,2}\s*\+?\s*(?:years?|yrs?)\b/gi) ?? []
  if (thresholds.length > 1) return { ok: null, status: 'unknown', years: null, need: null, core: '', minimumYears: null, maximumYears: null, ...(evidenceVersion === 1 ? { scopeUnconfirmed: true } : {}) }
  const assignment = term.match(/^\d{1,2}\s*\+?\s*(?:years?|yrs?)\s+in a dated assignment:\s*(.+)$/i)?.[1]
  const n = Number((evidenceVersion === 1 ? thresholds[0] : term)?.match(/\d+/)?.[0] ?? NaN)
  const need = Number.isFinite(n) ? n : null
  const value = assignment ?? (evidenceVersion === 1 && thresholds.length === 1 ? term.replace(thresholds[0], ' ') : term)
  const core = value.replace(EXPERIENCE_FILLER, ' ').replace(/[^\p{L}\p{N}&/ -]/gu, ' ').replace(/\s+/g, ' ').trim()
  const jobs = profile.work_experience ?? []
  let matching = jobs
  if (assignment) {
    // A duty mention does not date that assignment. Only explicitly named roles
    // can establish its duration; keep a possible extra assignment unresolved.
    matching = jobs.filter(j => containsTermRaw(j.role, core))
    const ambiguous = jobs.some(j => !matching.includes(j) && containsTermRaw(entrySourceText(j), core))
    const duration = workDurationAssessment(matching, now)
    const status = need !== null && duration.minimumYears !== null && duration.minimumYears >= need ? 'met' :
      ambiguous || (matching.length > 0 && (duration.maximumYears === null || (need !== null && duration.maximumYears >= need))) ? 'unknown' : 'unmet'
    return { ok: status === 'unknown' ? null : status === 'met', status, years: ambiguous ? null : (matching.length ? duration.years : 0), need, core, minimumYears: duration.minimumYears, maximumYears: ambiguous ? null : duration.maximumYears }
  }
  let possibleExtraEvidence = false
  if (core) {
    const country = gccCountryFromLocation(core)?.country ?? null
    if (country || /\b(gulf|gcc|middle east|mena|arabian)\b/i.test(core)) {
      matching = jobs.filter((j) => {
        const c = j.gcc_country?.trim() || gccCountryFromLocation(j.location)?.country
        return Boolean(c) && (!country || country === 'generic_gulf' || c === country)
      })
    } else if (evidenceVersion === 1) {
      // The general normalizer removes and/or. Only use the warehouse/logistics
      // alternative when the original actually allows an alternative (or /).
      const combinedWarehouseLogistics = /\bwarehous(?:e|ing)\b/i.test(term) && /\blogistics\b/i.test(term)
      if (combinedWarehouseLogistics && !/\b(?:warehouse|warehousing)\s*(?:or|\/)\s*logistics\b|\blogistics\s*(?:or|\/)\s*(?:warehouse|warehousing)\b/i.test(term)) {
        return { ok: null, status: 'unknown', years: null, need, core, minimumYears: null, maximumYears: null, scopeUnconfirmed: true }
      }
      matching = jobs.filter(j => {
        const evidence = datedRoleEvidence(j, core)
        possibleExtraEvidence ||= evidence.possible && !evidence.proven
        return evidence.proven
      })
    } else {
      matching = jobs.filter((j) => {
        const text = `${entrySourceText(j)}\n${j.company}`
        return containsTermRaw(text, core) || coversContentStems(core, text)
      })
    }
  }
  const duration = workDurationAssessment(matching, now)
  const status = matching.length === 0 ? possibleExtraEvidence ? 'unknown' : 'unmet' : need === null ? 'met'
    : duration.minimumYears !== null && duration.minimumYears >= need ? 'met'
    : !possibleExtraEvidence && duration.maximumYears !== null && duration.maximumYears < need ? 'unmet' : 'unknown'
  return { ok: status === 'unknown' ? null : status === 'met', status, years: possibleExtraEvidence ? null : matching.length ? duration.years : 0, need, core, minimumYears: duration.minimumYears, maximumYears: possibleExtraEvidence ? null : duration.maximumYears, ...(status === 'unknown' && possibleExtraEvidence ? { scopeUnconfirmed: true } : {}) }
}
