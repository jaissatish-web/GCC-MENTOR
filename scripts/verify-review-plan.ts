/**
 * Import-review LOGIC, kept after the presentation components it used to drive
 * were removed (2026-12-01).
 *
 * WHY THIS FILE EXISTS. the removed verify-review-before-profile.ts rendered the\r\n * also-removed ResumeAcceptanceReview to exercise the review plan. That component was never
 * mounted â€” reference analysis found zero app usages, only this test â€” so the
 * component and its sibling ImportReviewCard were deleted as superseded by the
 * live ProfileReviewWorkspace.
 *
 * What must NOT be deleted is the coverage. Everything below is about
 * lib/resumeParse/reviewPlan and lib/resumeParse/reviewChecks, which ARE used
 * live (app/profile/page.tsx imports both), plus readiness scoring and import
 * rebasing. Those assertions are the reason a candidate can defer a gap without
 * it being marked verified, and the reason changing a confirmed value asks for
 * confirmation again. Dropping them because their rendering vehicle went away
 * would have quietly removed real safety coverage.
 *
 * The ~10 lines that only asserted the removed component's markup are gone with
 * the component. Everything that tests behaviour is here.
 */
import './resolve-paths'
import assert from 'node:assert/strict'
import { importReviewPlan, rebaseImportField } from '../lib/resumeParse/reviewPlan'
import { resumeReviewChecks, type ReviewCheckEditor } from '../lib/resumeParse/reviewChecks'
import { currentRoleFingerprint } from '../lib/resumeParse/importReview'
import { calculateReadiness } from '../lib/readiness'
import { scoreProfileReadiness } from '../lib/gulfReadiness/fromProfile'
import type { ImportReview } from '../lib/resumeParse/importReview'

let failures = 0
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`  PASS  ${name}`)
  else { console.error(`  FAIL  ${name}`); failures++ }
}

const review: ImportReview = {
  version: 1, id: 'review', sourceText: '', createdAt: '',
  wordingStatus: 'not_needed', changes: [],
  imported: { roles: 0, skills: 0, qualifications: 0, certificates: 0 },
}
const editor: ReviewCheckEditor = {
  full_name: 'Example Person', email: 'person@example.com', phone: '+919876543210',
  professional_summary: '', skills: [], work_experience: [], education: [], certifications: [],
}

// ---- required vs optional --------------------------------------------------
{
  const clean = resumeReviewChecks(review, editor, () => null)
  check('a fresher can proceed without fabricated jobs, skills or qualifications',
    importReviewPlan(clean, {}).blocking.length === 0)
  check('optional missing skills remain outstanding, not blocking',
    importReviewPlan(clean, {}).later.some((c) => c.field === 'skills'))
}

// ---- malformed supplied values block --------------------------------------
{
  const bad = resumeReviewChecks(review, {
    ...editor, email: 'invalid',
    work_experience: [{ company: '', role: 'Engineer', start_date: '', description: '', highlights: '' }],
    skills: [{ name: '' }],
    certifications: [{ name: '', issue_date: '', expiry_date: '' }],
  }, () => null)
  const plan = importReviewPlan(bad, {})
  for (const field of ['email', 'work_experience.0.company', 'work_experience.0.start_date', 'skills.0.name', 'certifications.0.name']) {
    check(`${field} remains in the essential issue grouping`, plan.blocking.some((c) => c.field === field))
  }
}

// ---- uncertain facts may be deferred, never marked verified ----------------
{
  const warning = { id: 'warning', field: 'full_name', kind: 'check' as const, label: 'Name', before: '', after: '', reason: 'Please verify extracted name' }
  const uncertain = resumeReviewChecks({ ...review, changes: [warning] }, editor, () => null)
  const flag = uncertain.find((c) => c.field === 'full_name')!
  check('confirming an uncertain value clears its block',
    importReviewPlan(uncertain, { [flag.id]: flag.value }).blocking.length === 0)
  const changed = resumeReviewChecks({ ...review, changes: [warning] }, { ...editor, full_name: 'Different Person' }, () => null)
  check('changing a verified value requires verification again',
    importReviewPlan(changed, { [flag.id]: flag.value }).blocking.length === 1)
  check('uncertain extraction may be deferred without being marked verified',
    importReviewPlan(uncertain, {}).invalid.length === 0)
}

// ---- readiness ------------------------------------------------------------
{
  const base = { currently_in_gulf: true, ...editor }
  const invalidContact = calculateReadiness({ ...base, email: 'invalid', phone: '123' })
  const validContact = calculateReadiness(base)
  check('valid contact details score higher than invalid ones', validContact.score > invalidContact.score)
  check('invalid contact details are reported as missing',
    invalidContact.missing.some((c) => c.field === 'email') && invalidContact.missing.some((c) => c.field === 'phone'))

  const answers = { hasGulfExperience: true, currentlyInGulf: true } as const
  check('Gulf readiness reflects contact validity',
    scoreProfileReadiness({ email: 'person@example.com', phone: '+919876543210' }, answers).finalScore >
    scoreProfileReadiness({ email: 'invalid', phone: '123' }, answers).finalScore)

  const incompleteWork = { ...base, work_experience: [{ company: 'Example EPC', role: 'Engineer', start_date: '2020-01', description: '', highlights: [] }] }
  check('empty activities remain an actionable readiness gap',
    calculateReadiness(incompleteWork).missing.some((item) => item.field === 'work_experience'))
  check('adding activities clears that gap',
    !calculateReadiness({ ...incompleteWork, work_experience: [{ ...incompleteWork.work_experience[0], description: 'Commissioned control systems.' }] }).missing.some((item) => item.field === 'work_experience'))
}

// ---- merged-import field rebasing -----------------------------------------
{
  const draftForMerge = { work_experience: [{ company: 'New EPC', role: 'Engineer', start_date: '2020-01' }], education: [], certifications: [] } as unknown as import('../types/careerProfile').CareerProfileDraft
  const mergedForReview = { work_experience: [{ company: 'Old EPC', role: 'Engineer', start_date: '2010-01-01' }, { company: 'New EPC', role: 'Engineer', start_date: '2020-01-01' }], education: [], certifications: [] } as unknown as import('../types/careerProfile').CareerProfileFull
  check('review notes follow the newly merged job',
    rebaseImportField('work_experience.0.company', draftForMerge, mergedForReview) === 'work_experience.1.company')
  check('an ambiguous or removed role never points at unrelated data',
    rebaseImportField('work_experience.0.company', draftForMerge, { ...mergedForReview, work_experience: [] }) === 'work_experience')
}

// ---- current-status asks once, then remembers -----------------------------
{
  const currentEditor = { ...editor, work_experience: [{ company: 'Example', role: 'Engineer', start_date: '2020-01', end_date: '', description: 'Testing', highlights: '' }] }
  const currentCheck = resumeReviewChecks(review, currentEditor, () => null).find((c) => c.field.endsWith('current_status'))
  check('a missing end date needs an explicit current status', Boolean(currentCheck))
  check('an explicit current role is reused without asking again',
    !resumeReviewChecks({ ...review, currentRoles: [currentRoleFingerprint(currentEditor.work_experience[0])] }, currentEditor, () => null).some((c) => c.field.endsWith('current_status')))
}

// ---- deferring is safe ----------------------------------------------------
{
  const deferPlan = importReviewPlan(resumeReviewChecks(review, {
    ...editor, full_name: '', email: '', phone: '',
    work_experience: [{ company: '', role: 'Engineer', start_date: '', description: '', highlights: '' }],
  }, () => null), {})
  check('missing essential facts are safe to defer without inventing data', deferPlan.invalid.length === 0)
  check('deferred gaps stay visible', deferPlan.outstanding.some((c) => c.field === 'full_name'))

  const bad = resumeReviewChecks(review, { ...editor, email: 'invalid' }, () => null)
  check('malformed supplied values must be corrected or cleared',
    importReviewPlan(bad, {}).invalid.some((c) => c.field === 'email'))
}

console.log(failures === 0
  ? '\nPASS import review logic: required vs optional, uncertain facts, changed-value invalidation, valid-data readiness and Gulf scoring, merged-import rebasing, current-status reuse'
  : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)

