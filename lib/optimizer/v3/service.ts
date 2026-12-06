import { controlledRequirementEvidence } from './requirementFacets'
import { applyRoleInstructions, excludesNewRolePoint, omitInstructionSkill, planApplicationNotes, projectInstructionResponsibilities } from '../applicationNotes'
import { planTailoringReview, tailoringSuggestionsFor, type TailoringSuggestion } from '../tailoringReview'
import { jobEvidenceMap, type JobEvidenceRow } from './jobEvidenceMap'
/**
 * Optimizer v3 — the bridge between the engine (./engine.ts) and the product
 * (2026-10-02, founder-approved, tested in scripts/opt-lab — docs/18).
 *
 *   getAnalysisV3()  the analysis, cached per user + job + profile version in
 *                    job_analyses (input_hash 'v3:…'), so the setup screen's
 *                    check and the build share ONE analysis call
 *   checkReport()    what the setup screen shows before optimizing: field match,
 *                    expected score per level, certificates to ask about
 *   buildV3()        the CV, in the exact shapes the existing screens read
 *                    (OptimizedContent, skills_order, ResumeDocument, MatchReport)
 *
 * Added points remain pending unless explicitly confirmed during this application
 * setup. Previous consent never verifies a new duty. Certificates and licences are
 * never written — `ask_certifications` offers them to the user instead.
 */
import { buildResumeDocument, drivingLicenceLine, type ResumeDocument } from '@/lib/resumeDocument'
import type { CareerProfileFull, FieldVisibility } from '@/types/careerProfile'
import type { ExperienceBlock, OptimizationLevel, OptimizedContent } from '@/types/package'
import type { OptimizationTarget, SelectedBlocks } from '@/lib/ai/buildOptimizationPrompt'
import { analysisInputHash, baselineDocument, profileFingerprint, sha256 } from '../analyze'
import { getAnalysisByHash, saveAnalysis } from '../analysisStore'
import { scoreDocumentFromResume, scoreResume, type ScoreDocument } from '../score'
import { applySuggestionsToDocument, type Suggestion } from '../suggestions'
import { containsTermRaw, containsTermInSentence } from '../text'
import { assessScreeningCredential } from '../scoreV2'
import { maxNewPoints } from './prompts'
import type { KeywordKind, MatchReport, MatchScore } from '../types'
import { addableAt, analyzeV3, confirmedDutyText, regroupEducationRequirement, regroupExperienceRequirement, targetFromAnalysis, writeV3, type AnalysisV3 } from './engine'
import { assessedMaximum, assessedGain } from '../scoreAvailability'
import { reviewScoreQuality } from '../qualityReview'
import { dutySuggestions, recommendedLevel, selectedAnalysis, resumeSkillSuggestions, confirmedResumeSkills, type DutySuggestion, type ResumeSkillSuggestion } from './preselection'

const FIXED = new Set(['education', 'experience_years', 'certification', 'licence'])
const ASKABLE = new Set(['certification', 'licence'])
/** Kinds High's tick-list asks about: things a candidate holds but often never wrote (2026-10-02). */
const ASK_SKILL = new Set(['tool', 'standard', 'skill', 'equipment'])

// job_analyses.input_hash must be exactly 64 characters, so the v3 key is hashed again.
export const v3Hash = (title: string, industry: string | null, jd: string | null) => sha256('v12-scoped-evidence:' + analysisInputHash(title, industry, jd))
const modeOf = (jd: string | null) => (jd && jd.trim() ? 'job_description' : 'target_title_only') as 'job_description' | 'target_title_only'

/** Certificates are rechecked after cache reads. Saved skill changes must
 * invalidate grouping because they can establish or remove a scored facet. */
const workKey = (p: CareerProfileFull) => profileFingerprint({ ...p, certifications: [] })

function profileCredential(profile: CareerProfileFull, term: string) {
  const lines = (profile.certifications ?? []).map((c) => [c.name, c.issuer ?? ''].join(' '))
  const licence = drivingLicenceLine(profile)
  if (licence) lines.push(licence)
  return assessScreeningCredential(lines, term)
}

/** A named credential on file need not be valid at the time of application. */
export function profileHolds(profile: CareerProfileFull, term: string): boolean {
  return profileCredential(profile, term).status === 'met'
}

/**
 * Certificates changed, nothing else: no model call. A certificate or licence
 * the job asks for that the profile now holds moves from "not shown" (C) to
 * "shown" (A) — the same literal check the analysis itself applies.
 */
export function regroupCertifications(a: AnalysisV3, profile: CareerProfileFull): AnalysisV3 {
  const base = withoutCertificateStep(a)
  return {
    ...base,
    requirements: base.requirements.map((r) => {
      // Experience is re-judged on every read from the profile's own roles, so
      // analyses stored before 2026-10-03 ("ICU experience" missing for an ICU
      // nurse) are corrected too (lib/optimizer/experienceMet.ts).
      if (r.kind === 'experience_years') return regroupExperienceRequirement(r, profile)
      if (r.kind === 'education') return regroupEducationRequirement(r, profile)
      return r.group === 'C' && ((ASKABLE.has(r.kind) && profileHolds(profile, r.term)) || (ASK_SKILL.has(r.kind) && profileListsSkill(profile, r.term)))
        ? { ...r, group: 'A' as const, location: null, regrouped: HELD }
        : r
    }),
  }
}

/** True when the profile's Skills list names this requirement (a tool, standard or skill the user confirmed). */
export function profileListsSkill(profile: CareerProfileFull, term: string): boolean {
  return (profile.skills ?? []).some((s) => containsTermRaw(s.name, term))
}

const HELD = 'certificate on the profile'
/** The analysis as the model and its checks left it — what is stored, so a certificate the user later removes stops counting. */
function withoutCertificateStep(a: AnalysisV3): AnalysisV3 {
  return {
    ...a,
    requirements: a.requirements.map((r) => (r.regrouped === HELD || r.regrouped === 'certificate added by the user' ? { ...r, group: 'C' as const, regrouped: undefined } : r)),
  }
}

async function readCached(userId: string, profile: CareerProfileFull, hash: string): Promise<{ analysis: AnalysisV3; id: string; exact: boolean } | null> {
  const stored = await getAnalysisByHash(userId, hash)
  const tp = stored?.targetProfile as unknown as { v3?: AnalysisV3; v3WorkKey?: string } | undefined
  if (!stored || !tp?.v3) return null
  if (stored.profileFingerprint === profileFingerprint(profile)) return { analysis: tp.v3, id: stored.id, exact: true }
  if (tp.v3WorkKey && tp.v3WorkKey === workKey(profile)) return { analysis: tp.v3, id: stored.id, exact: false }
  return null
}

async function storeAnalysis(opts: { userId: string; profile: CareerProfileFull; hash: string; title: string; jd: string | null; analysis: AnalysisV3 }): Promise<string | null> {
  const target = targetFromAnalysis(opts.analysis, opts.title, modeOf(opts.jd))
  return saveAnalysis({
    userId: opts.userId,
    profileId: opts.profile.id,
    inputHash: opts.hash,
    targetJobTitle: opts.title,
    targetProfile: { ...target, v3: withoutCertificateStep(opts.analysis), v3WorkKey: workKey(opts.profile) } as unknown as typeof target,
    bridges: [],
    profileFingerprint: profileFingerprint(opts.profile),
  })
}

export async function getAnalysisV3(opts: {
  userId: string
  profile: CareerProfileFull
  targetJobTitle: string
  targetIndustry: string | null
  jobDescription: string | null
  route: string
  /** Reviewed replies may never create a different analysis after the choices were shown. */
  cacheOnly?: boolean
}): Promise<{ analysis: AnalysisV3; analysisId: string | null; cached: boolean }> {
  const hash = v3Hash(opts.targetJobTitle, opts.targetIndustry, opts.jobDescription)
  const hit = await readCached(opts.userId, opts.profile, hash)
  // The certificate step is code only, so it runs on every answer: a licence
  // from the paperwork questions, or a certificate in other words, counts too.
  if (hit?.exact) return { analysis: regroupCertifications(hit.analysis, opts.profile), analysisId: hit.id, cached: true }
  if (hit) {
    const analysisId = await storeAnalysis({ userId: opts.userId, profile: opts.profile, hash, title: opts.targetJobTitle, jd: opts.jobDescription, analysis: hit.analysis })
    return { analysis: regroupCertifications(hit.analysis, opts.profile), analysisId: analysisId ?? hit.id, cached: true }
  }
  if (opts.cacheOnly) throw new Error('That résumé review has expired or your Career Profile changed. Open the review again.')
  const raw = await analyzeV3(opts.profile, opts.targetJobTitle, opts.jobDescription, opts.route)
  const analysisId = await storeAnalysis({ userId: opts.userId, profile: opts.profile, hash, title: opts.targetJobTitle, jd: opts.jobDescription, analysis: raw })
  return { analysis: regroupCertifications(raw, opts.profile), analysisId, cached: false }
}

/** True when getAnalysisV3 would answer without a model call — no rate-limit slot needed. */
export async function isAnalysisCachedV3(userId: string, profile: CareerProfileFull, title: string, industry: string | null, jd: string | null): Promise<boolean> {
  return !!(await readCached(userId, profile, v3Hash(title, industry, jd)))
}

/** The share of the job's fixed requirements (degree, years, certificates, licences) the profile meets. */
export function qualificationsOf(a: AnalysisV3): number | null {
  const fixed = a.requirements.filter((q) => FIXED.has(q.kind))
  if (!fixed.length || fixed.some(q => q.group === 'U')) return null
  const w = (q: { importance: string }) => (q.importance === 'must' ? 3 : 1)
  return Math.round((100 * fixed.filter((q) => q.group === 'A').reduce((n, q) => n + w(q), 0)) / fixed.reduce((n, q) => n + w(q), 0))
}

/** The best score a level can honestly reach: every allowed keyword placed. */
function ceilingAt(base: ScoreDocument, a: AnalysisV3, level: OptimizationLevel, target: ReturnType<typeof targetFromAnalysis>, quals: number | null, extraCerts: string[] = [], extraSkills: string[] = []) {
  const allowed = [...a.requirements.filter((q) => q.group === 'A' && !q.coverageFacet && !q.scopeReview && !FIXED.has(q.kind)), ...addableAt(a, level)].map((q) => q.term)
  const doc: ScoreDocument = {
    ...base,
    experience: [...base.experience, { entryId: 'ceiling', role: '', bullets: allowed }],
    certifications: [...base.certifications, ...extraCerts],
    skills: [...base.skills, ...extraSkills],
  }
  return scoreResume(doc, target, quals).total
}

export interface CheckReport {
  jobEvidence: JobEvidenceRow[]
  tailoringSuggestions: TailoringSuggestion[]
  recommendedLevel: OptimizationLevel | null
  resumeSkills: ResumeSkillSuggestion[]
  beforeScore: MatchScore
  dutySuggestions: DutySuggestion[]
  mode: 'job_description' | 'target_title_only'
  fieldMatch: AnalysisV3['fieldMatch']
  jobField: string
  candidateField: string
  before: number | null
  /** "Up to" per level — the honest ceiling. */
  expected: Record<OptimizationLevel, number | null>
  askCertifications: Array<{ term: string; importance: 'must' | 'nice'; gain: number | null }>
  /** High's tick-list: tools, standards, skills, equipment the job lists that the profile does not show. */
  askSkills: Array<{ term: string; importance: 'must' | 'nice'; gain: number | null }>
  /** High's best score if the user really has every skill and certificate the job asks for. */
  highIfConfirmed: number | null
}

/** A generated typical advert is role context, not an employer's requirements. */
function decisionTarget(a: AnalysisV3, title: string, jd: string | null, typical: boolean) {
  const t = targetFromAnalysis(a, title, modeOf(typical ? null : jd))
  return typical ? { ...t, screening_requirements: [] } : t
}

export function checkReport(profile: CareerProfileFull, analysis: AnalysisV3, title: string, jd: string | null, fv?: Partial<FieldVisibility> | null, typical = false): CheckReport {
  // Only duties the setup can actually offer count toward its honest ceiling.
  // Inferred summary-only soft skills and invalid owner/kind rows remain gaps.
  const roleIds = profile.work_experience.map(e => e.id)
  const offered = typical ? [] : dutySuggestions(analysis, roleIds)
  const a = selectedAnalysis(analysis, { summary: true, experienceIds: roleIds, confirmedRequirements: offered.map(s => s.id) }, 'high')
  const target = decisionTarget(a, title, jd, typical)
  const quals = typical ? null : qualificationsOf(a)
  const base = scoreDocumentFromResume(baselineDocument(profile, title, fv))
  const beforeScore = scoreResume(base, target, quals)
  const before = beforeScore.total
  const expected = {
    easy: assessedMaximum(before, ceilingAt(base, a, 'easy', target, quals)),
    moderate: assessedMaximum(before, ceilingAt(base, a, 'moderate', target, quals)),
    high: assessedMaximum(before, ceilingAt(base, a, 'high', target, quals)),
  }
  // What a certificate the user really holds would add, at the default level.
  const askCertifications = a.requirements
    .filter((q) => !typical && q.group === 'C' && ASKABLE.has(q.kind) && profileCredential(profile, q.term).reason === 'credential_not_shown')
    .map((q) => {
      const withCert = { ...a, requirements: a.requirements.map((r) => (r === q ? { ...r, group: 'A' as const } : r)) }
      const gain = assessedGain(ceilingAt(base, withCert, 'moderate', target, qualificationsOf(withCert), [q.term]), expected.moderate)
      return { term: q.term, importance: q.importance, gain }
    })
    .sort((x, y) => x.gain === null || y.gain === null ? 0 : y.gain - x.gain)
    .slice(0, 6)
  // High's tick-list (founder, 2026-10-02): what each one would add at High
  // if the user really has it, and the best High can reach with all of them.
  const promote = (qs: typeof a.requirements) => ({ ...a, requirements: a.requirements.map((r) => (qs.includes(r) ? { ...r, group: 'A' as const } : r)) })
  // Explicitly confirmed skills are application-only, even for a career change;
  // they never imply the candidate performed this job's responsibilities.
  const skillQs = typical ? [] : a.requirements.filter(q => resumeSkillSuggestions(analysis).some(s => s.term === q.term && s.kind === q.kind))
  const askSkills = skillQs
    .map((q) => {
      const withIt = promote([q])
      return { term: q.term, importance: q.importance, gain: assessedGain(ceilingAt(base, withIt, 'high', target, qualificationsOf(withIt), [], [q.term]), expected.high) }
    })
    .sort((x, y) => (x.importance === y.importance ? x.gain === null || y.gain === null ? 0 : y.gain - x.gain : x.importance === 'must' ? -1 : 1))
    .slice(0, 15)
  // Only actual selectable resume skills contribute to this possibility; missing
  // licences/certificates remain screening gaps, never assumed to close.
  const all = promote(skillQs)
  const highIfConfirmed = assessedMaximum(expected.high, ceilingAt(base, all, 'high', target, qualificationsOf(all), [], skillQs.map((q) => q.term)))
  const eligible = new Set([...offered, ...resumeSkillSuggestions(analysis)].map(s => s.term))
  return { tailoringSuggestions:tailoringSuggestionsFor(profile,analysis,typical,{jobDescription:jd,targetTitle:title}), jobEvidence: typical ? [] : jobEvidenceMap(profile, analysis.requirements, jd, eligible), beforeScore, resumeSkills: typical ? [] : resumeSkillSuggestions(analysis), mode: target.mode, fieldMatch: a.fieldMatch, jobField: a.jobField, candidateField: a.candidateField, before, expected, askCertifications, askSkills, highIfConfirmed, recommendedLevel: typical ? 'easy' : before === null || Object.values(expected).some(value => value === null) ? null : recommendedLevel(before, expected as Record<OptimizationLevel, number>), dutySuggestions: typical ? [] : dutySuggestions(a, profile.work_experience.map(e => e.id)) }
}

export type BuildV3Result =
  | {
      ok: true
      optimizedContent: OptimizedContent
      skillsOrder: string[]
      documentSnapshot: ResumeDocument
      report: MatchReport
      stats: { ms: number; caught: number; keptOriginal: number; newPoints: number; autoApplied: boolean }
    }
  | { ok: false; status: number; error: string }

/** An editorial suggestion only. Never remove a job or saved fact automatically. */
export function trimCandidates(profile: CareerProfileFull, analysis: AnalysisV3, selectedRoleIds: readonly string[]): NonNullable<MatchReport['trim_candidates']> {
  const terms = analysis.requirements.filter(r => r.group === 'A' && !FIXED.has(r.kind)).map(r => r.term)
  if (!terms.length) return []
  const supported = (text: string) => terms.some(term => containsTermInSentence(text, term, []))
  return profile.work_experience.flatMap(role => {
    const bullets = role.highlights ?? []
    if (!selectedRoleIds.includes(role.id) || bullets.length < 3 || !bullets.some(supported)) return []
    const text = [...bullets].reverse().find(b => b.length >= 20 && !/\d|\b(certified|licen[cs]e|safety|incident)\b/i.test(b) && !supported(b))
    return text ? [{ block: role.id, text }] : []
  }).slice(0, 4)
}

export async function buildV3(opts: {
  profile: CareerProfileFull
  target: OptimizationTarget
  level: OptimizationLevel
  selectedBlocks: SelectedBlocks
  jobDescription: string | null
  analysis: AnalysisV3
  analysisId: string | null
  autoApply: boolean
  /** No advert was pasted: jobDescription is the typical Gulf advert for the title. */
  typicalAdvert?: boolean
  route: string
  giveUpAt?: number
}): Promise<BuildV3Result> {
  const { profile, target: tf, level, jobDescription: jd } = opts
  const typical = opts.typicalAdvert === true || !jd?.trim()
  const selections = opts.selectedBlocks.tailoringReview
  const selectedBlocks = typical || selections !== undefined
    ? { ...opts.selectedBlocks, confirmedRequirements: [], confirmedSkills: [] }
    : opts.selectedBlocks
  const review = selections === undefined ? null : planTailoringReview(profile,opts.analysis,level,selections,{
    typical,jobDescription:jd,targetTitle:tf.target_job_title,summary:selectedBlocks.summary,skills:selectedBlocks.skills,
    experienceIds:selectedBlocks.experienceIds,applicationNotes:selectedBlocks.applicationNotes,
  })
  if (review && 'error' in review) return {ok:false,status:422,error:review.error}
  const approved = review?.plan
  const notes = selectedBlocks.applicationNotes && planApplicationNotes(selectedBlocks.applicationNotes, profile, level)
  if (notes && 'error' in notes) return { ok: false, status: 422, error: notes.error }
  const plan = notes ? notes.plan : null
  const a = selectedAnalysis(opts.analysis, selectedBlocks, level)
  const preselected = Array.isArray(selectedBlocks.confirmedRequirements)
  const title = tf.target_job_title
  const additions = approved?.skills ?? confirmedResumeSkills(opts.analysis, selectedBlocks, level).filter(s => !profileListsSkill(profile, s.term) && (!plan || !omitInstructionSkill(plan, s.term)))
  // Application-only facts are never passed to the writer as company evidence.
  // They are appended after writing, exclusively in this document's Skills list.
  const scopedProfile: CareerProfileFull = {
    ...profile,
    ...(plan ? {
      work_experience: profile.work_experience.map(role => {
        const exact = applyRoleInstructions(plan, role)
        return { ...role, company: plan.companies.get(role.id) ?? role.company, ...(exact ? { description: exact.description } : {}) }
      }),
      projects: profile.projects?.map(p => ({ ...p, responsibilities: projectInstructionResponsibilities(plan, p.id, p.responsibilities) })),
    } : {}),
    skills: [...profile.skills.filter(s => !plan || !omitInstructionSkill(plan, s.name)), ...additions.map((s, i) => ({
      id: `resume-skill:${sha256(s.id)}`, profile_id: profile.id, name: s.term,
      sort_order: Math.max(-1, ...profile.skills.map(k => k.sort_order)) + i + 1,
      created_at: profile.updated_at ?? profile.created_at,
    }))],
  }
  let w
  try {
    w = approved ? {
      level, summary:approved.summary??'', summaryKeptOriginal:approved.summary===undefined,
      summaryAdded:[], jobs:[], skillsOrder:[], ms:0, inputTokens:0, outputTokens:0, caught:[],
    } : await writeV3(profile, title, jd, a, level, opts.route)
  } catch (e) {
    console.error('optimizer v3: write failed', e instanceof Error ? e.message : String(e))
    return { ok: false, status: 503, error: 'Writing your CV did not finish this time. Your job is saved — please try again.' }
  }

  const addable = addableAt(a, level)
  const suggestions: Suggestion[] = []
  const blocks: ExperienceBlock[] = []
  const kept: NonNullable<MatchReport['kept_original']> = []
  const sorted = [...profile.work_experience].sort((x, y) => x.sort_order - y.sort_order)
  for (const e of sorted) {
    const job = w.jobs.find((j) => j.id === e.id)
    const selected = selectedBlocks.experienceIds.includes(e.id)
    const source = e.highlights ?? []
    const exact = plan && applyRoleInstructions(plan, e)
    if (approved) {
      const lineEdits = approved.experience.get(e.id) ?? exact?.bullets
      for (const {option,text} of approved.choices) {
        if (option.roleId===e.id && option.action==='add') suggestions.push({id:option.id,block:e.id,requirement:option.requirement??'',text,status:'confirmed'})
      }
      blocks.push({profile_experience_id:e.id,was_optimized:lineEdits!==undefined,generated_bullets:lineEdits??null,
        ...(lineEdits!==undefined ? {user_edited_bullets:lineEdits} : {}),source_bullets:source,claims:[]})
      continue
    }
    if (!job || !selected) {
      blocks.push({ profile_experience_id: e.id, was_optimized: Boolean(exact), generated_bullets: exact?.bullets ?? null, ...(exact ? { user_edited_bullets: exact.bullets } : {}), source_bullets: source, claims: [] })
      continue
    }
    const candidatePoints = preselected
      ? addable.filter(r => r.location === e.id && job.bullets.some(b => b.isNew && containsTermRaw(b.text, r.term)))
        .filter(r => !source.some(b => containsTermRaw(b, r.term)))
        .map(r => confirmedDutyText(r.term))
        .filter((text): text is string => text !== null)
        .slice(0, level === 'easy' ? 0 : maxNewPoints(level))
        .map(text => ({ text, isNew: true }))
      : job.bullets.filter(b => b.isNew)
    const newPts = candidatePoints.filter(b => !plan || !excludesNewRolePoint(plan, e.id, b.text))
    newPts.forEach((b, i) => {
      suggestions.push({
        id: `${e.id}:v3:${i}`,
        block: e.id,
        requirement: addable.find((r) => (!preselected || r.location === e.id) && containsTermRaw(b.text, r.term))?.term ?? '',
        text: b.text,
        status: preselected ? 'confirmed' : 'pending',
      })
    })
    if (job.keptOriginal) kept.push({ block: e.id, reason: 'grounding' })
    const rewritten = job.keptOriginal ? source : job.bullets.filter((b) => !b.isNew).map((b) => b.text)
    const prioritized = plan?.roles.get(e.id)?.some(edit => edit.action !== 'add')
    // Removing, retaining or prioritizing exact source lines takes precedence
    // over the writer for this block. Adding alone can preserve its approved rewrite.
    const fixed = exact && !prioritized && plan ? applyRoleInstructions(plan, { ...e, highlights: rewritten })?.bullets : exact?.bullets
    const preserved = fixed ?? rewritten
    const generated = preselected ? [...preserved, ...newPts.map(b => b.text).filter(text => !preserved.some(x => x.toLowerCase() === text.toLowerCase()))] : preserved
    blocks.push({
      profile_experience_id: e.id,
      was_optimized: Boolean(exact) || !job.keptOriginal || (preselected && newPts.length > 0),
      generated_bullets: !exact && job.keptOriginal && !(preselected && newPts.length > 0) ? null : generated,
      ...(exact ? { user_edited_bullets: generated } : {}),
      source_bullets: source,
      claims: [],
    })
  }
  const summaryOn = selectedBlocks.summary && !w.summaryKeptOriginal
  if (!approved && selectedBlocks.summary && w.summaryKeptOriginal) kept.push({ block: 'summary', reason: 'grounding' })

  // Skills: reorder only, by id.
  const idsByName = new Map(profile.skills.map((s) => [s.name, s.id]))
  const skillsOrder = w.skillsOrder.map((n) => idsByName.get(n)).filter((x): x is string => !!x)
  const original = [...profile.skills].sort((x, y) => x.sort_order - y.sort_order).map((s) => s.id)

  const optimizedContent: OptimizedContent = {
    summary: { generated: summaryOn ? w.summary : '', source_profile_summary: profile.professional_summary ?? '' },
    experience_blocks: blocks,
    ...(kept.length ? { fallback_used: { summary: kept.some((k) => k.block === 'summary'), experience_ids: kept.filter((k) => k.block !== 'summary').map((k) => k.block) } } : {}),
    skills_reordered: Boolean(approved?.prioritizedSkills.length) || selectedBlocks.skills !== false && skillsOrder.length === original.length && skillsOrder.some((id, i) => id !== original[i]),
  }
  const existingOrder = approved ? [...approved.prioritizedSkills, ...original.filter(id=>!approved.prioritizedSkills.includes(id))] :
    selectedBlocks.skills !== false && skillsOrder.length === original.length ? skillsOrder : original
  const finalOrder = [...existingOrder, ...scopedProfile.skills.filter(s => !profile.skills.some(p => p.id === s.id)).map(s => s.id)]
  const documentSnapshot = buildResumeDocument({ profile: scopedProfile, optimizedContent, skillsOrder: finalOrder, fieldVisibility: profile.field_visibility, targetJobTitle: title })

  // ---- the report the result screens read
  const baseDocument = baselineDocument(profile, title, profile.field_visibility)
  const acceptedWording = new Map<string, Set<string>>()
  for (const {option,text} of approved?.choices ?? []) {
    if (option.action !== 'add' || !option.requirement) continue
    const rendered = option.section === 'skills'
      ? documentSnapshot.skills.some(s => s.name === text)
      : documentSnapshot.experience.some(row => row.entry.id === option.roleId && row.bullets.includes(text))
    if (!rendered) continue
    const terms = acceptedWording.get(option.requirement) ?? new Set<string>()
    terms.add(text)
    acceptedWording.set(option.requirement, terms)
  }
  const baseTarget = decisionTarget(a, title, jd, typical)
  // The accepted exact equivalent should score consistently with the draft.
  // Add this alias only to this new application and only if it actually rendered.
  // Controlled screening and facets still use their original stricter matcher.
  const draftTarget = acceptedWording.size ? { ...baseTarget, keywords: baseTarget.keywords.map(k =>
    k.coverage_facet || controlledRequirementEvidence(k.term) || !acceptedWording.has(k.term)
      ? k : { ...k, aliases: [...new Set([...k.aliases,...acceptedWording.get(k.term)!])] },
  ) } : baseTarget
  const target = await reviewScoreQuality([baseDocument, documentSnapshot], draftTarget, opts.route, opts.giveUpAt)
  const quals = typical ? null : qualificationsOf(a)
  const check = checkReport(profile, a, title, jd, profile.field_visibility, typical)
  const score = (d: ResumeDocument): MatchScore => scoreResume(scoreDocumentFromResume(d), target, quals)
  const before = score(baseDocument)
  const after = score(documentSnapshot)
  const pending = suggestions.filter((s) => s.status === 'pending')
  const kindOf = (k: string): KeywordKind => (({ licence: 'certification', equipment: 'skill', standard: 'tool', experience_years: 'domain' }) as Record<string, KeywordKind>)[k] ?? (k as KeywordKind)
  const report: MatchReport = {
    report_version: 1,
    engine: 'v3',
    mode: target.mode,
    analysis_id: opts.analysisId,
    target,
    bridges: [],
    profile_fingerprint: profileFingerprint(profile),
    qualifications: quals,
    before,
    max_total: assessedMaximum(check.expected.high, after.total),
    level,
    after,
    // A selection is not a successful rewrite: explain only the terms actually
    // present in this frozen resume, and retain failed/dropped additions as gaps.
    why_fits: after.keywords.filter(q => q.credit > 0).map(q => ({term:q.term, where:q.where})),
    gaps: [...new Map([
      ...after.keywords.filter(q => q.credit === 0).map(q => ({term:q.term, importance:q.importance, kind:q.kind})),
      ...(after.v2?.screening ?? []).filter(q => q.status !== 'met' && q.uncertainty_reason !== 'insufficient_date_precision').map(q => ({term:q.term, importance:q.importance, kind:kindOf(q.kind)})),
    ].map(q => [`${q.kind}:${q.term.toLowerCase()}`, q])).values()],
    kept_original: kept,
    ...(!typical && a.requirements.some(row=>row.scopeReview) ? { requirement_scope_review: a.requirements.filter(row=>row.scopeReview).map(row=>row.advertQuote ?? row.term).slice(0,12) } : {}),
    ...(plan?.count ? {
      application_notes_applied: plan.count,
      application_note_roles: [...new Set([...plan.roles.keys(), ...plan.companies.keys()])],
      application_note_projects: [...plan.projects.keys()],
      application_note_bullets: documentSnapshot.experience.flatMap(row => {
        const original = profile.work_experience.find(role=>role.id===row.entry.id)
        const originalLines = [...(original?.highlights ?? []), ...(original?.description ?? '').split(/\r?\n/)]
        return (plan.roles.get(row.entry.id) ?? []).filter(edit=>edit.action==='add' && row.bullets.includes(edit.value) && !originalLines.includes(edit.value))
          .map(edit=>({block:row.entry.id,text:edit.value}))
      }),
    } : {}),
    ...(jd && !typical ? { trim_candidates: trimCandidates(profile, a, selectedBlocks.experienceIds.filter(id => !plan?.roles.has(id))) } : {}),
    decision_outcomes: [
      ...(approved?.choices.filter(({option})=>option.action==='add').map(({option})=>({
        term:option.requirement??option.text,kind:option.section==='skills'?'skill' as const:'duty' as const,
        ...(option.roleId?{role:option.destination}:{}),status:'included' as const,
      }))??[]),
      ...addable.filter(row => preselected && row.location && selectedBlocks.experienceIds.includes(row.location)).map(row => {
        const role = scopedProfile.work_experience.find(entry => entry.id === row.location)
        return {
          term: row.term, kind: 'duty' as const, role: role ? [role.role, role.company].filter(Boolean).join(' · ') : undefined,
          status: suggestions.some(item => item.block === row.location && item.requirement === row.term && item.status === 'confirmed') ? 'included' as const : 'not_added' as const,
        }
      }),
      ...confirmedResumeSkills(opts.analysis, selectedBlocks, level).map(row => ({
        term: row.term, kind: 'skill' as const,
        status: additions.some(skill => skill.id === row.id) ? 'included' as const : 'not_added' as const,
      })),
    ],
    generated_at: new Date().toISOString(),
    suggestions,
    resume_only_skills: additions.map(s => ({id: `resume-skill:${sha256(s.id)}`, term:s.term})),
    auto_applied: preselected && suggestions.some(s => s.status === 'confirmed'),
    projected_with_suggestions: pending.length ? score(applySuggestionsToDocument(documentSnapshot, pending)).total : after.total,
    // Product goals never impose a floor on the measured score. Only show a reachable goal.
    target_band: before.total === null || check.expected[level] === null ? undefined : level === 'high'
      ? ((check.expected.high as number) >= 75 ? [75, 95] : undefined)
      : ((check.expected[level] as number) >= Math.min(100, before.total + (level === 'easy' ? 10 : 25))
        ? [Math.min(100, before.total + (level === 'easy' ? 10 : 25)), Math.min(100, before.total + (level === 'easy' ? 10 : 25))]
        : undefined),
    field_match: { match: a.fieldMatch, job_field: a.jobField, candidate_field: a.candidateField },
    ask_certifications: check.askCertifications,

    ...(opts.typicalAdvert && jd ? { advert_source: 'typical' as const, typical_advert: jd } : {}),
    added_terms: [
      ...new Set([
        ...(summaryOn ? w.summaryAdded : []),
        ...w.jobs.filter((j) => !j.keptOriginal && selectedBlocks.experienceIds.includes(j.id)).flatMap((j) => j.bullets.flatMap((b) => (b.isNew ? [] : b.added ?? []))),
      ]),
    ],
  }
  return {
    ok: true,
    optimizedContent,
    skillsOrder: finalOrder,
    documentSnapshot,
    report,
    stats: { ms: w.ms, caught: w.caught.length, keptOriginal: kept.length, newPoints: suggestions.length, autoApplied: preselected && suggestions.length > 0 },
  }
}
