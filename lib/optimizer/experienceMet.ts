import type { CareerProfileFull } from '@/types/careerProfile'
import { workDurationAssessment } from '@/lib/experienceYears'
import { gccCountryFromLocation } from '@/lib/jobMatch/gccLocation'
import { entrySourceText } from './evidence'
import { containsTermRaw, coversContentStems } from './text'
import { operatorProjectQuote, operatorScope } from './v3/scopeEvidence'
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

const INSTR_SCOPE = /\b(?:instrumentation|instrument(?:s| mechanics?| technicians?| engineer(?:ing)?))\b/i
const EPC = /\b(?:EPC|engineering,? procurement(?:,? and|,)? construction)\b/i
const FIELD_WORK = /\b(?:field|site|onsite|on-site|onshore|offshore)\b/i
const EXECUTION_ACTION = String.raw`(?:performed|executed|conducted|carried out|completed|delivered)`
const DISCIPLINE = String.raw`(?:(?:hands[- ]on|field|site|on[- ]?site|instrument|instruments|instrumentation|DCS|SIS|PLC|controls?)\s+){0,4}`
const INSTALLATION_ACTION = new RegExp(String.raw`\b(?:installed|installing)\b|\b${EXECUTION_ACTION}\s+${DISCIPLINE}installation\b`, 'i')
const COMMISSIONING_ACTION = new RegExp(String.raw`(?<!pre[- ])\bcommissioned\b|\b${EXECUTION_ACTION}\s+${DISCIPLINE}commissioning\b`, 'i')
const JOINT_ACTION = new RegExp(String.raw`\b${EXECUTION_ACTION}\s+${DISCIPLINE}(?:installation\s+(?:and|&)\s+${DISCIPLINE}commissioning|commissioning\s+(?:and|&)\s+${DISCIPLINE}installation)\b`, 'i')
const NON_EXECUTION = /\b(?:plan(?:s|ned|ning)?|schedules?|schedul(?:ed|ing)|review(?:ed|ing)?|design(?:ed|ing|s)?|documentation|documents?|procedures?|drawing[s]?|specifications?|tracking|tracked|witness(?:ed|ing)?|monitor(?:ed|ing)?|supervis(?:ed|ing|ion)|oversee|oversaw|overseeing|administrat\w*|prepar(?:ed|ing|ation)|coordina\w*|records?|reports?|readiness)\b/i
const LIMITED_ACTIVITY = /\b(?:only|solely|temporarily|part[- ]time|short[- ]term|(?:first|last|final|initial)\s+(?:(?:\d+|few|several)\s+)?(?:days?|weeks?|months?|years?)|(?:for|during)\s+(?:a period of\s+)?(?:an?\s+|(?:about|approximately)\s+)?(?:\d+(?:\.\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|few|several)\s+(?:days?|weeks?|months?|years?)|(?:from|between|in)\s+(?:19|20)\d{2})\b/i
const RELEVANT_ACTIVITY = /\b(?:install(?:ed|ing|ation)|commission(?:ed|ing))\b/i

function handsOn(line: string, action: RegExp) {
  // Non-execution language is checked before the predicate match. Mixed
  // statements may warrant review, but won't certify full assignment years.
  const candidateAction = new RegExp(String.raw`^\s*(?:[-•*]\s*)?(?:I\s+)?(?:(?:successfully|personally|directly|independently)\s+)*(?:installed|installing|commissioned|${EXECUTION_ACTION})\b`, 'i')
  const passive = /\b(?:is|was|were|be|been)\s+(?:installed|commissioned)\b/i
  return candidateAction.test(line) && !passive.test(line) && !NON_EXECUTION.test(line) &&
    (action.test(line) || JOINT_ACTION.test(line))
}

function installationCommissioningScope(term: string) {
  const joint = /\binstall(?:ation|ing)\b/i.test(term) && /(?<!pre[- ])\bcommissioning\b/i.test(term) &&
    /\band\b/i.test(term) && !/\b(?:or|either)\b/i.test(term)
  if (!joint) return null
  // If the advert names extra scope, don't lower the requirement to a known
  // subset (e.g. subsea, supervisory or Greenfield experience).
  const extra = term.replace(OIL_GAS_SITE,' ').replace(EPC,' ').replace(/\b(?:oil|gas)\b/gi,' ')
    .replace(/\b(?:minimum|min|at least|over|more than|years?|yrs?|of|in|with|within|and|the|a|an|hands[- ]on|proven|actual|experience|work|working|involving|for|field|site|on-site|onsite|site-based|instrumentation|instrument|instruments|installation|installing|commissioning|project|projects|activities|responsibilities|required|must|relevant)\b|[\d\s+'’&/.,()-]/gi,'')
  return { tight: !extra }
}

function scopedRole(role: CareerProfileFull['work_experience'][number], term: string, operators: string[] | null) {
  const text = [role.description ?? '', ...(role.highlights ?? [])].join('\n')
  const sourceLines = text.split(/(?<=[.!?])\s+|[;\n]+/u).filter(line => !WEAK_EXPERIENCE.test(line) && !/\b(?:didn[’']t|wasn[’']t|contractor|vendor|third[- ]party|standards? only)\b/i.test(line))
  const joint = installationCommissioningScope(term)
  const operatorProof = operators ? operatorProjectQuote(text, operators) : null
  const explicitAssignment = /^(?:(?:i was |was )?(?:assigned|seconded|deployed) (?:to|as|on)|(?:project|assignment|work) scope\s*:)/i
  const anchors = [role.role ?? '', ...sourceLines.filter(line=>explicitAssignment.test(line.trim()))]
  const contextual = (line: string) => {
    const evidence = [line,...anchors]
    if (/\b(?:university|school|hotel|residential|retail|commercial buildings?|hvac|non[- ](?:oil|industrial))\b/i.test(line)) return false
    return (!INSTR_SCOPE.test(term) || evidence.some(item=>INSTR_SCOPE.test(item))) &&
      (!OIL_GAS_SITE.test(term) || evidence.some(item=>OIL_GAS_SITE.test(item))) &&
      (!EPC.test(term) || evidence.some(item=>EPC.test(item))) &&
      (!FIELD_WORK.test(term) || evidence.some(item=>FIELD_WORK.test(item)))
  }
  // Compare each action with its own project context, with whole-role scope
  // allowed only when the role title or explicit assignment states it.
  const installations = sourceLines.filter(line=>handsOn(line, INSTALLATION_ACTION))
  const commissioning = sourceLines.filter(line=>handsOn(line, COMMISSIONING_ACTION))
  const eligible = (line: string) => contextual(line) && !LIMITED_ACTIVITY.test(line)
  const installed = installations.find(eligible)
  const commissioned = commissioning.find(eligible)
  const related = sourceLines.find(line=>RELEVANT_ACTIVITY.test(line))
  const proven = (!joint || joint.tight && Boolean(installed && commissioned)) && (!operators || Boolean(operatorProof))
  return { proven, possible: Boolean(joint && related) || Boolean(operatorProof),
    quote: operatorProof ?? ([installed ?? installations[0], commissioned ?? commissioning[0]].filter((line, i, a) => line && a.indexOf(line) === i).map(line => line!.trim()).join(' ') || related?.trim() || '') }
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
  evidenceVersion?: 1 | 2,
): { ok: boolean | null; status: 'met' | 'unmet' | 'unknown'; years: number | null; need: number | null; core: string; minimumYears: number | null; maximumYears: number | null; scopeUnconfirmed?: boolean; source?: { roleId: string; quote: string } } {
  if (evidenceVersion !== undefined) term = term.replace(YEAR_WORD_PATTERN, word => String(YEAR_WORDS.indexOf(word.toLowerCase()) + 1))
  const thresholds = term.match(evidenceVersion !== undefined ? /\b(?:\d{1,2}\s*(?:to|[-–—])\s*)?\d{1,2}\s*\+?\s*(?:years?|yrs?)\b/gi : /\b\d{1,2}\s*\+?\s*(?:years?|yrs?)\b/gi) ?? []
  if (thresholds.length > 1) return { ok: null, status: 'unknown', years: null, need: null, core: '', minimumYears: null, maximumYears: null, ...(evidenceVersion !== undefined ? { scopeUnconfirmed: true } : {}) }
  const assignment = term.match(/^\d{1,2}\s*\+?\s*(?:years?|yrs?)\s+in a dated assignment:\s*(.+)$/i)?.[1]
  const n = Number((evidenceVersion !== undefined ? thresholds[0] : term)?.match(/\d+/)?.[0] ?? NaN)
  const need = Number.isFinite(n) ? n : null
  const value = assignment ?? (evidenceVersion !== undefined && thresholds.length === 1 ? term.replace(thresholds[0], ' ') : term)
  const core = value.replace(EXPERIENCE_FILLER, ' ').replace(/[^\p{L}\p{N}&/ -]/gu, ' ').replace(/\s+/g, ' ').trim()
  const jobs = profile.work_experience ?? []
  let matching = jobs
  const operators = evidenceVersion === 2 ? operatorScope(term) : null
  if (evidenceVersion === 2 && (installationCommissioningScope(term) || operators)) {
    const checks = jobs.map(role => ({ role, ...scopedRole(role, term, operators) }))
    const complete = checks.filter(row=>row.proven)
    const partial = checks.some(row=>row.possible && !row.proven)
    const duration = workDurationAssessment(complete.map(row=>row.role), now)
    const status = complete.length && (need === null || duration.minimumYears !== null && duration.minimumYears >= need) ? 'met' :
      partial || complete.length > 0 && (duration.maximumYears === null || need !== null && duration.maximumYears >= need) ? 'unknown' : 'unmet'
    const proof = complete.find(row=>row.quote) ?? checks.find(row=>row.possible && row.quote)
    return { ok: status === 'unknown' ? null : status === 'met', status, need, core,
      years: complete.length ? duration.years : partial ? null : 0,
      minimumYears: complete.length ? duration.minimumYears : null, maximumYears: partial ? null : duration.maximumYears,
      ...(status === 'unknown' && partial ? { scopeUnconfirmed: true } : {}),
      ...(proof ? { source: { roleId: proof.role.id, quote: proof.quote } } : {}) }
  }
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
    } else if (evidenceVersion !== undefined) {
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
