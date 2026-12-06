/** Match education against recorded qualifications, never titles or institution names. */
export type EducationAssessment = {
  status: 'met' | 'unmet' | 'unknown'
  evidence: string | null
  reason: 'recorded_degree' | 'different_degree' | 'different_specialization' | 'missing_specialization' | 'no_degree_record' | 'ambiguous_requirement' | 'employer_equivalence'
}

type Entry = { degree: string; field_of_study?: string | null }
const DEGREE = {
  btech: /\b(?:b\s*tech|bachelor (?:of |in )?technology)\b/,
  beng: /\b(?:b e|b eng|beng|bachelor (?:of |in )?engineering)\b/,
  bsc: /\b(?:b\s*sc|b s|bs|bachelor (?:of |in )?science)\b/,
  bcom: /\b(?:b\s*com|bachelor (?:of |in )?commerce)\b/,
  bba: /\b(?:bba|bachelor (?:of |in )?business administration)\b/,
  ba: /\b(?:b a|ba|bachelor (?:of |in )?arts)\b/,
  mtech: /\b(?:m\s*tech|master (?:of |in )?technology)\b/,
  meng: /\b(?:m e|meng|m eng|master (?:of |in )?engineering)\b/,
  msc: /\b(?:m\s*sc|m s|ms|master (?:of |in )?science)\b/,
  mba: /\b(?:mba|master (?:of |in )?business administration)\b/,
  diploma: /\bdiploma\b/,
} as const
const FIELD = {
  ece: /\b(?:ece|electronics (?:and )?communications?(?: engineering)?)\b/,
  instrumentation: /\b(?:instrumentation(?: and control)?|control and instrumentation)\b/,
  controls: /\bcontrol(?:s| systems?)? engineering\b/,
  mechanical: /\bmechanical\b/, electrical: /\belectrical\b/,
  electronics: /\belectronics\b(?! (?:and )?communications?\b)/,
  civil: /\bcivil\b/, chemical: /\bchemical\b/,
  computerScience: /\b(?:computer science|cse)\b/, computerEngineering: /\bcomputer engineering\b/,
  software: /\bsoftware engineering\b/, finance: /\bfinance\b/,
  accounting: /\baccounting\b/, commerce: /\bcommerce\b/, nursing: /\bnursing\b/,
} as const
const ENGINEERING_FIELDS = new Set<keyof typeof FIELD>(['ece', 'instrumentation', 'controls', 'mechanical', 'electrical', 'electronics', 'civil', 'chemical', 'computerEngineering', 'software'])
const BACHELOR = new Set<keyof typeof DEGREE>(['btech', 'beng', 'bsc', 'bcom', 'bba', 'ba'])
const ENGINEERING_DEGREE = new Set<keyof typeof DEGREE>(['btech', 'beng', 'mtech', 'meng'])
const INCOMPLETE = /\b(?:no|without|pursuing|incomplete|not (?:held|completed|awarded|obtained|earned)|(?:currently )?studying|in progress|expected(?: graduation)?|awaiting (?:results?|award))\b/
const normalize = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\bBE\b/g, 'B E').replace(/\bME\b/g, 'M E').toLowerCase().replace(/&/g, ' and ').replace(/['’]s\b/g, 's').replace(/[^a-z0-9]+/g, ' ').trim()
const keys = <T extends string>(patterns: Readonly<Record<T, RegExp>>, value: string): T[] => (Object.keys(patterns) as T[]).filter(key => patterns[key].test(value))
const unknown = (reason: EducationAssessment['reason']): EducationAssessment => ({ status: 'unknown', evidence: null, reason })

export function assessEducationRequirement(entries: readonly Entry[], requirement: string, employerReview = false, relatedFieldReview = employerReview): EducationAssessment {
  const raw = requirement.trim()
  const requirementText = normalize(raw)
  if (!requirementText || INCOMPLETE.test(requirementText)) return unknown('ambiguous_requirement')
  const relatedEngineering = relatedFieldReview && /\bor (?:a |an )?related engineering (?:field|discipline|degree|speciali[sz]ation)(?:\s+(?:required|preferred))?[.!]?$/i.test(raw)
  const namedBranches = relatedEngineering ? raw.replace(/,?\s+or\s+(?:a[n]?\s+)?related engineering (?:field|discipline|degree|speciali[sz]ation)(?:\s+(?:required|preferred))?[.!]?$/i,'') : raw
  const clauses = namedBranches.split(/\s+or\s+(?!(?:an?\s+)?equivalent\b)|\s*\/\s*/i).map(normalize)
  // Do not score conjunctive degrees as interchangeable alternatives.
  if (clauses.some(value => keys(DEGREE, value).length > 1)) return unknown('ambiguous_requirement')
  // There is no fixed profession or degree catalogue. Unlisted credentials
  // still match an exact completed record, not a shared word or a job title.
  const exact = (value: string) => normalize(value).replace(/^(?:a |an )?(?:completed |minimum )?/, '').replace(/ (?:degree )?(?:required|mandatory|preferred)$/, '').trim()
  const wanted = exact(raw)
  const recorded = entries.find(row => {
    const title = row.degree.trim(), subject = row.field_of_study?.trim()
    if (!title || INCOMPLETE.test(normalize([title, subject].filter(Boolean).join(' ')))) return false
    return [title, ...(subject ? [`${title} ${subject}`, `${title} in ${subject}`] : [])].some(value => exact(value) === wanted)
  })
  if (recorded) return { status: 'met', reason: 'recorded_degree', evidence: [recorded.degree.trim(), recorded.field_of_study?.trim()].filter(Boolean).join(' — ') }
  // Copy-editing often puts several alternative branches before a trailing
  // "or equivalent". Recognize the named list without merging disciplines.
  const equivalent = /\b(?:or|and) (?:an? )?equivalent\b/.test(requirementText)
  const branchList = raw.replace(/,?\s+or\s+(?:an?\s+)?equivalent\s*[.]?$/i, '').split(/,\s*/).map(normalize)
  const relatedBranches = namedBranches.split(/,\s*|\s+or\s+/i).map(normalize)
  const namedRelated = employerReview && relatedEngineering && relatedBranches.length > 0 &&
    relatedBranches.every(branch => keys(FIELD, branch).some(field=>ENGINEERING_FIELDS.has(field))) &&
    relatedBranches.slice(1).every(branch=>keys(FIELD,branch).length===1 && !/\band\b/.test(branch))
  const reviewClauses = namedRelated ? relatedBranches : employerReview && equivalent && branchList.length > 1 &&
    branchList.slice(1).every(x => /^(?:[a-z]+ ){0,3}engineering$/i.test(x) && keys(FIELD,x).length === 1) ? branchList : clauses
  const options = reviewClauses.filter(value => value && !/^(?:an? )?(?:equivalent|equivalent degree|related field)$/.test(value))
  const totalDegrees = keys(DEGREE, requirementText)
  const fieldsOf = (value: string) => keys(FIELD, Object.values(DEGREE).reduce((rest, pattern) => rest.replace(pattern, ' '), value))
    .filter(field=>field !== 'controls' || employerReview)
  const totalFields = fieldsOf(requirementText)
  const rules = options.map(value => {
    const explicitDegrees = keys(DEGREE, value)
    const fields = fieldsOf(value)
    const degrees = explicitDegrees.length ? explicitDegrees : totalDegrees.length === 1 ? totalDegrees : []
    const hasBachelor = /\bbachelors?\b|\bundergraduate degree\b/.test(value) || (!degrees.length && fields.length > 0 && /\bbachelors?\b/.test(requirementText))
    const engineering = /\bengineering\b/.test(value) && !degrees.length && (hasBachelor || /\bdegree\b/.test(value))
    // A named but unknown specialization is not a generic degree requirement.
    const ambiguousField = !fields.length && !totalFields.length && !/\b(?:technology|engineering|science|commerce|arts|business administration)\b$/.test(value) && /\b(?:in|with specialization in|major in) \w/.test(value) &&
      !/\b(?:bachelor|master) in (?:engineering|technology|science|arts|commerce|business administration)\b/.test(value)
    return { degrees, fields: fields.length ? fields : totalFields.length === 1 ? totalFields : [], hasBachelor, engineering, ambiguousField }
  }).filter(rule => rule.degrees.length || rule.hasBachelor || rule.engineering)
  if (!rules.length || rules.every(rule => rule.ambiguousField)) return unknown('ambiguous_requirement')

  const completed = entries.flatMap(entry => {
    const degree = normalize(entry.degree)
    const text = normalize([entry.degree, entry.field_of_study].filter(Boolean).join(' '))
    if (!degree || INCOMPLETE.test(text)) return []
    return [{ degree, text, families: keys(DEGREE, degree), fields: fieldsOf(text), evidence: [entry.degree.trim(), entry.field_of_study?.trim()].filter(Boolean).join(' — ') }]
  })
  if (!completed.length) return unknown('no_degree_record')
  let matchingDegree = false, missingField = false, indeterminateDegree = false
  let possibleEquivalent: string | null = null
  for (const candidate of completed) for (const rule of rules.filter(rule => !rule.ambiguousField)) {
    const hasEngineering = /\bengineering\b/.test(candidate.text) || candidate.families.some(family => family === 'beng' || family === 'meng') || (candidate.families.some(family => ENGINEERING_DEGREE.has(family)) && candidate.fields.some(field => ENGINEERING_FIELDS.has(field)))
    const degreeMatches = rule.degrees.length
      ? candidate.families.some(family => rule.degrees.includes(family) || (equivalent && hasEngineering && ENGINEERING_DEGREE.has(family) && rule.degrees.some(accepted => ENGINEERING_DEGREE.has(accepted) && BACHELOR.has(accepted) === BACHELOR.has(family))))
      : (rule.hasBachelor ? candidate.families.some(family => BACHELOR.has(family)) || /\bbachelors?\b/.test(candidate.degree) : candidate.families.some(family => ENGINEERING_DEGREE.has(family)) || /\bdegree\b/.test(candidate.degree)) && (!rule.engineering || hasEngineering)
    if (!degreeMatches) { if (!candidate.families.length || (rule.engineering && candidate.families.some(family => ENGINEERING_DEGREE.has(family)) && !candidate.fields.length)) indeterminateDegree = true; continue }
    matchingDegree = true
    if (employerReview && (equivalent || namedRelated) && hasEngineering && candidate.fields.some(field=>ENGINEERING_FIELDS.has(field))) possibleEquivalent = candidate.evidence
    if (!rule.fields.length || rule.fields.every(field => candidate.fields.includes(field))) return { status: 'met', evidence: candidate.evidence, reason: 'recorded_degree' }
    if (!candidate.fields.length) missingField = true
  }
  if (possibleEquivalent) return { status:'unknown', evidence:possibleEquivalent, reason:'employer_equivalence' }
  if (missingField) return unknown('missing_specialization')
  if ((!matchingDegree && indeterminateDegree) || rules.some(r => r.ambiguousField)) return unknown('ambiguous_requirement')
  return { status: 'unmet', evidence: null, reason: matchingDegree ? 'different_specialization' : 'different_degree' }
}

export function assessEducationLines(lines: readonly string[], requirement: string, employerReview = false, relatedFieldReview = employerReview): EducationAssessment {
  // The renderer puts the institution after the dash; institutional names cannot prove the candidate's subject.
  return assessEducationRequirement(lines.map(line => ({ degree: line.split(/\s+[—–]\s+/, 1)[0] ?? '' })), requirement, employerReview, relatedFieldReview)
}
