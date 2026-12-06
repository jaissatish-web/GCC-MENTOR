import { affirmativeScopeEvidence, controlledRequirementEvidence, directRequirementQuote, recordedFacetQuote, relatedRequirementQuote } from './requirementFacets'
import type { CareerProfileFull } from '@/types/careerProfile'
import { containsTermRaw } from '../text'
import { assessScreeningCredential } from '../scoreV2'
import { inflectedDutyEvidence, positiveStatements } from './claimChecks'
import { operatorProjectQuote, operatorScope } from './scopeEvidence'
import type { Requirement } from './engine'

export type EvidenceStatus = 'supported' | 'related' | 'ask' | 'gap' | 'unknown'
export interface JobEvidenceRow {
  term: string
  importance: Requirement['importance']
  status: EvidenceStatus
  advert: string
  source: { label: string; quote: string } | null
  question: boolean
  scopeReview?: true
  employerReview?: true
  workStatusReview?: true
}

// Copy only an actual passage, never the model's reconstruction or an arbitrary
// "match". Accept whitespace normalization but preserve the advert's wording.
export function exactExcerpt(text: string | null, value: unknown): string | null {
  if (!text || typeof value !== 'string') return null
  const quote = value.replace(/\s+/g, ' ').trim()
  const normalized = text.replace(/\s+/g, ' ')
  if (quote.length < 2 || quote.length > 320) return null
  const lower = normalized.toLowerCase(), sought = quote.toLowerCase()
  const word = /[\p{L}\p{N}]/u
  for (let start = lower.indexOf(sought); start >= 0; start = lower.indexOf(sought, start + 1)) {
    const end = start + quote.length
    if ((word.test(quote[0]) && word.test(normalized[start - 1] ?? '')) ||
        (word.test(quote.at(-1) ?? '') && word.test(normalized[end] ?? ''))) continue
    return normalized.slice(start, end)
  }
  return null
}

const YEAR = String.raw`\b\d{1,2}\s*\+?\s*(?:years?|yrs?)\b`
const NESTED = new RegExp(`(${YEAR}[^.!?;\\n]{1,160}?),?\\s+of which\\s+(${YEAR}[^.!?;\\n]{1,100})`, 'gi')

/** Parse the explicit "X years ..., of which Y years ..." construction only.
 * Each label is independently assessable; both retain their exact advert text.
 */
export function nestedExperienceClauses(jd: string | null): Array<{ term: string; advert_quote: string }> {
  if (!jd) return []
  return [...jd.matchAll(NESTED)].flatMap(([, first, second]) => {
    const part = second.match(/^(\d{1,2}\s*\+?\s*(?:years?|yrs?))\s+(?:are\s+)?(?:in|on|as)\s+(.+)$/i)
    if (!part || new RegExp(YEAR, 'i').test(part[2])) return []
    const scope = part[2].trim().replace(/^(?:a|an|the)\s+/i, '').replace(/\s+role$/i, '')
    const general = first.trim().replace(/['’]\s*(?:experience\s+)?in\s+the\s+of\s+specialization\s+within\s+/i, ' in ').replace(/\s+industry$/i, '')
    return [{ term: general, advert_quote: first.trim() }, { term: part[1] + ' in a dated assignment: ' + scope, advert_quote: second.trim() }]
  })
}

export function verifiedAdvertExcerpt(jd: string | null, term: string, suggested: unknown): string | null {
  const passage = exactExcerpt(jd, suggested)
  const derived = nestedExperienceClauses(jd).find(row => row.term === term)
  if (derived) return exactExcerpt(jd, derived.advert_quote)
  // A genuine quote about a different requirement is not supporting evidence.
  return passage && exactExcerpt(passage, term) ? passage : exactExcerpt(jd, term)
}

const order = (left: Requirement, right: Requirement) => Number(right.importance === 'must') - Number(left.importance === 'must')

export function jobEvidenceMap(profile: CareerProfileFull, requirements: Requirement[], jd: string | null, eligible: ReadonlySet<string>): JobEvidenceRow[] {
  const rows: JobEvidenceRow[] = []
  const highlighted = new Set<string>()
  for (const r of [...requirements].sort(order)) {
    const advert = verifiedAdvertExcerpt(jd, r.term, r.advertQuote)
    if (!advert) continue
    if (r.scopeReview) {
      rows.push({term:r.term, importance:r.importance, advert, status:'unknown', source:null, question:false, scopeReview:true})
      continue
    }
    if (r.kind === 'work_status') {
      rows.push({term:r.term, importance:r.importance, advert, status:'unknown', source:r.quote ? { label:'Work status recorded in your profile', quote:r.quote } : null, question:false, workStatusReview:true})
      continue
    }
    const role = profile.work_experience.find(e => e.id === r.location)
    const find = (lines: Array<string | null | undefined>, label: string) => {
      for (const line of lines) {
        if (!line) continue
        for (const text of line.split(/\n/)) {
          const positive = positiveStatements(text).trim()
          if (!positive) continue
          const quote = r.group === 'B' ? (!controlledRequirementEvidence(r.term) || affirmativeScopeEvidence(r.quote) ? exactExcerpt(positive, r.quote) : null) :
            controlledRequirementEvidence(r.term) ? directRequirementQuote(text, r.term, r.kind === 'responsibility')?.slice(0, 320) ?? null :
            r.coverageFacet ? recordedFacetQuote(text, r.term, r.kind === 'responsibility')?.slice(0, 320) ?? null :
            (containsTermRaw(positive, r.term) || (r.kind === 'responsibility' && inflectedDutyEvidence(positive, r.term))) ? positive.slice(0, 320) : null
          if (quote) return { label, quote }
        }
      }
      return null
    }
    let source: JobEvidenceRow['source'] = null
    const operators = operatorScope(r.term)
    if (r.kind === 'experience_years' && r.experienceAssessment?.source && role) {
      source = { label:[role.role,role.company].filter(Boolean).join(' · '), quote:r.experienceAssessment.source.quote.slice(0,320) }
    } else if (operators) {
      const quote = role && operatorProjectQuote([role.description, ...(role.highlights ?? [])].filter(Boolean).join('\n'), operators)
      source = quote && role ? { label:[role.role,role.company].filter(Boolean).join(' · '), quote:quote.slice(0,320) } : null
    } else if (r.kind === 'education' && (r.educationAssessment?.status === 'met' || r.educationAssessment?.reason === 'employer_equivalence') && r.educationAssessment.evidence) {
      source = { label: 'Education', quote: r.educationAssessment.evidence }
    } else if (r.group === 'A' || r.group === 'B') {
      if (role) source = find([...(r.group === 'A' && !r.coverageFacet && !controlledRequirementEvidence(r.term) ? [role.role] : []), role.description, ...(role.highlights ?? [])], [role.role, role.company].filter(Boolean).join(' · '))
      if (!source && r.group === 'A') {
        if (r.kind === 'certification') {
          const recorded = (profile.certifications ?? []).find(c => assessScreeningCredential([c.name], r.term).status === 'met')
          source = recorded ? { label:'Certifications', quote:recorded.name } : null
        } else if (!['licence', 'experience_years', 'education'].includes(r.kind)) {
          source = find([profile.professional_summary], 'Career summary') ??
            find((profile.skills ?? []).map(s => s.name), 'Skills')
        }
      }
    }
    // Standalone projects are not employer duties. Surface only the person's
    // responsibility text, not the project's scope, equipment or client names.
    if (!source && !operators && !['education', 'certification', 'licence', 'experience_years'].includes(r.kind) && r.group !== 'B') {
      for (const p of profile.projects ?? []) {
        source = find([p.responsibilities, ...(p.achievements ?? [])], 'Project: ' + p.name)
        if (source) break
      }
    }
    if (!source && r.kind === 'responsibility') {
      for (const entry of profile.work_experience) {
        const quote = relatedRequirementQuote([entry.description, ...(entry.highlights ?? [])].filter(Boolean).join('\n'), r.term)
        if (quote) { source = {label:[entry.role,entry.company].filter(Boolean).join(' · '),quote:quote.slice(0,320)}; break }
      }
    }
    const canAsk = eligible.has(r.term) && r.group !== 'A'
    const employerReview = r.educationAssessment?.reason === 'employer_equivalence'
    const status: EvidenceStatus = employerReview ? 'unknown' : r.group === 'A' && (source || r.kind === 'experience_years') ? 'supported' :
      canAsk ? 'ask' : source ? 'related' : ['A','U'].includes(r.group) ? 'unknown' : 'gap'
    const key = r.term.toLowerCase()
    const question = canAsk && highlighted.size < 3 && !highlighted.has(key)
    if (question) highlighted.add(key)
    rows.push({ term: r.term, importance: r.importance, status, advert, source, question, ...(employerReview ? {employerReview:true as const} : {}) })
  }
  return rows
}
