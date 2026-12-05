'use client'


import { ReferralWorkspaceLink } from '@/components/referrals/ReferralWorkspaceLink'
import { REVIEW_RECOVERY_KEY, reviewSource, reviewStorage, readReviewRecovery, writeReviewRecovery, clearReviewRecovery } from '@/lib/resumeReviewRecovery'

import { validProfileEmail, validProfilePhone, validProfileLinkedIn } from '@/lib/profileFieldValidity'
import { rebaseImportField } from '@/lib/resumeParse/reviewPlan'
import { INTAKE_KEY, contextFromProfile } from '@/lib/careerIntake/shared'
import { ProfileReviewWorkspace, type ReviewWorkspaceIssue } from '@/components/profile/review/ProfileReviewWorkspace'
import profileFormStyles from '@/components/profile/review/ProfileReviewWorkspace.module.css'
import { ImportComparison } from '@/components/profile/ImportComparison'
import { PrecisionDateField } from '@/components/profile/review/PrecisionDateField'
import { RowActions } from '@/components/profile/review/RowActions'
import { editorDateFact, editorDatePayload, editorDateInvalid, importedEditorDateFact } from '@/lib/profileEditorDates'
import { type DatePrecision } from '@/lib/profileDatePrecision'
import { digestSource, identifyReattachedSource, type ReviewSourceIdentity } from '@/lib/profileReviewSource'
import { ProfilePhotoDraft } from '@/components/profile/ProfilePhotoDraft'
import { ProfilePhotoPicker } from '@/components/profile/ProfilePhotoPicker'
import { resumeReviewChecks } from '@/lib/resumeParse/reviewChecks'
import { confirmationDigest } from '@/lib/resumeParse/reviewConfirmations'
import { importReviewPlan } from '@/lib/resumeParse/reviewPlan'
import { currentImportValue, applyImportChange } from '@/lib/resumeParse/reviewEditor'
import { WorkExperienceItem } from '@/components/profile/WorkExperienceItem'
import { sortedWorkRoles } from '@/lib/profileWorkNavigation'
import { currentRoleFingerprint, type ImportReview } from '@/lib/resumeParse/importReview'
import { organizeCategoryEntries, type CategoryMetadata } from '@/lib/profileCategories'
import { ProfileBlockCategories, focusProfileBlockCategory } from '@/components/profile/ProfileBlockCategories'
import { PROFILE_BLOCKS, profileBlockForCategory } from '@/lib/careerProfileBlocks'
import { GulfContext } from '@/components/layout/GulfContext'
import { CareerProfileResumeButton } from '@/components/resume/CareerProfileResumeButton'
import { PageSkeleton } from '@/components/ui/Skeleton'

import Link from 'next/link'
import { usePathname, useRouter, useSearchParams } from 'next/navigation'
import {
  Children,
  isValidElement,
  Suspense,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { Button, buttonVariants } from '@/components/ui/Button'
import { Input } from '@/components/ui/Input'
import { Card } from '@/components/ui/Card'
import ReadinessRing from '@/components/ui/ReadinessRing'
import { Toggle } from '@/components/ui/Toggle'
import { ResumeImport } from '@/components/profile/ResumeImport'
import { TypicalDuties } from '@/components/profile/TypicalDuties'
import {
  StatusChip,
  ViewHeader,
  type SectionStatus,
  type SectionSummary,
} from '@/components/profile/ProfileOverview'
import { CompletenessView, type SectionBlock } from '@/components/profile/CompletenessView'
import { GulfReadinessView } from '@/components/profile/GulfReadinessView'
import { CvVisibilitySettings } from '@/components/profile/CvVisibilitySettings'
import { totalExperienceYears } from '@/lib/experienceYears'
import { gccCountryFromLocation } from '@/lib/jobMatch/gccLocation'
import { cn } from '@/lib/utils'
import { GULF_COUNTRIES } from '@/lib/utils'
import { CAREER_PROFILE_DRAFT_KEY, CAREER_PROFILE_PARSE_NOTES_KEY, CLAIMED_SCAN_RESULT_KEY } from '@/lib/onboardingDraft'
import { buildProposedProfileUpdates, type ProposedProfileUpdate } from '@/lib/profileProposedUpdates'
import { mergeDraftIntoProfile, describeReplaceLosses } from '@/lib/profileMerge'
import { DEFAULT_FIELD_VISIBILITY } from '@/lib/fieldVisibility'
import { isHeadlineEntry, profileHeadline, setProfileHeadline } from '@/lib/resumeHeadline'
import { calculateReadiness, fieldPointsFor, type ReadinessResult } from '@/lib/readiness'
import { scoreCareerPreparation as scoreProfileReadiness, answersFromReadinessCategory } from '@/lib/gulfReadiness/fromProfile'
import { toDateInputValue } from '@/lib/partialDates'
import { splitPhone, joinPhone } from '@/lib/phone'
import { TextField, TextAreaField, SelectField, DateField, PhoneField } from '@/components/ui/FormField'
import { FieldLabel } from '@/components/ui/FieldLabel'
import type { ReadinessCategory, PassportType } from '@/types/careerProfile'
import type { ArabicLevel, CareerProfileDraft, CareerProfileFull, FieldVisibility, PaperworkStatus } from '@/types/careerProfile'
import type { AtsScoreResult } from '@/lib/ai/atsScorePrompt'
import type { ParseWarning } from '@/lib/resumeParse/check'
import { ParseNotes } from '@/components/profile/ParseNotes'
import { ExperienceTimeline, ProfileWorkspaceNav, type WorkspaceSection } from '@/components/profile/ProfileWorkspaceNav'
import { ProjectEditor, type EditableProject } from '@/components/profile/ProjectEditor'
import type { DraftProject, ProfileProject } from '@/types/careerProfile'
import { SavedAdditionalDetails, SavedContactDetails, SavedProfileFacts, SavedProjects, SavedSkills } from '@/components/profile/SavedProfileSections'
import { ProfileRecord } from '@/components/profile/ProfileRecord'
import { PHOTO_CHECKLIST } from '@/lib/gulfReadiness/config'

/**
 * Does the saved profile hold real content worth protecting? Used to decide
 * whether an incoming draft (from the sessionStorage handoff at mount, or from
 * the inline ResumeImport panel) loads straight into the editor or must go
 * through the add-or-replace choice. Module scope so both call sites share the
 * one heuristic and it cannot drift between them.
 */
/** The stored `updated_at` a save is checked against (audit H08, migration 051). */
function versionOf(saved: CareerProfileFull | null): string | null {
  return (saved as { updated_at?: string | null } | null)?.updated_at ?? null
}

function hasSavedProfileContent(saved: CareerProfileFull | null): boolean {
  // A deliberately incomplete saved profile is still an existing profile.
  return !!saved?.id
}

/** Career Profile summary/reports are read-only. All edit links open details.
 * Legacy overview/settings URLs resolve to that same canonical editor. */
type ProfileView = 'summary' | 'details' | 'completeness' | 'readiness'
const PROFILE_VIEWS: readonly ProfileView[] = ['summary', 'details', 'completeness', 'readiness']
const MAIN_CLASS = 'ui-page-default mx-auto flex min-h-dvh w-full flex-col bg-canvas'

function viewFromParams(params: { get: (key: string) => string | null }): ProfileView {
  const v = params.get('view')
  if (v === 'overview' || v === 'settings') return 'details'
  if (v && (PROFILE_VIEWS as readonly string[]).includes(v)) return v as ProfileView
  const improve = params.get('improve')
  if (improve === 'gulf') return 'readiness'
  if (improve === 'strength') return 'completeness'
  if (params.get('open')) return 'details'
  // The summary is the default; import links retain explicit review/replace.
  return params.get('import') ? 'details' : 'summary'
}

// ---------------------------------------------------------------------------
// Editable row shapes (client-side editor state). Each row carries a client
// `key` for React list identity plus an optional `id` preserved from a loaded
// profile so the PUT's upsert-by-id reconciliation keeps row identity.
// ---------------------------------------------------------------------------

function uid(): string {
  return crypto.randomUUID()
}

/** Employment gap (GET /api/profile's computed `employment_gaps`, TASK-067). */
interface EmploymentGap {
  gapStartDate: string
  gapEndDate: string
  gapMonths: number
  precedingCompany: string | null
  followingCompany: string | null
}

interface EditableWork {
  key: string
  id?: string
  company: string
  role: string
  start_date: string
  end_date: string
  end_date_unconfirmed?: boolean
  start_date_precision?: DatePrecision | null
  end_date_precision?: DatePrecision | null
  location: string
  description: string
  highlights: string
  /** GCC-tagged country, or '' = not GCC-based (TASK-067 `gcc_country`). */
  gcc_country: string
}

interface EditableSkill {
  key: string
  id?: string
  name: string
}

interface EditableCert {
  key: string
  id?: string
  name: string
  issuer: string
  issue_date: string
  expiry_date: string
  issue_date_precision?: DatePrecision | null
  expiry_date_precision?: DatePrecision | null
}

interface EditableEdu {
  key: string
  id?: string
  degree: string
  institution: string
  field_of_study: string
  start_year: string
  end_year: string
}

interface EditableAdditional extends CategoryMetadata {
  key: string
  id?: string
  label: string
  value: string
}

interface EditorData {
  currently_in_gulf: boolean
  current_employer: string
  current_project: string
  target_job_title: string
  target_industry: string
  target_country: string
  target_company: string
  full_name: string
  photo_url: string
  nationality: string
  date_of_birth: string
  passport_type: string
  passport_validity_date: string
  visa_status: string
  /** null = not answered: nothing is printed on the CV (launch audit 2026-10-02 — a default "No" printed "Visa not transferable"). */
  visa_transferable: boolean | null
  notice_period: string
  current_location: string
  phone: string
  whatsapp: string
  email: string
  linkedin_url: string
  professional_summary: string
  // Driving license (TASK-067, docs/GCC_READINESS_JOB_MATCH.md §5). Nullable:
  // null = not yet answered; the UI must NOT collapse it to a coerced false.
  has_driving_license: boolean | null
  driving_license_country: string
  driving_license_category: string
  driving_license_validity_date: string
  // Gulf paperwork & presentation (migration 060, Gulf Readiness v2). Selects
  // hold '' for "not answered", sent as null.
  photo_checklist_confirmed: boolean
  degree_attestation: string
  professional_licence: string
  saudi_verification: string
  arabic_level: string
  field_visibility: FieldVisibility
  work_experience: EditableWork[]
  skills: EditableSkill[]
  certifications: EditableCert[]
  education: EditableEdu[]
  projects?: EditableProject[]
  additional_information: EditableAdditional[]
}

/** Validate tab checkpoint structure before giving it back to the canonical editor. */
function isReviewEditor(value: unknown): value is EditorData {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const candidate = value as Record<string, unknown>
  const base = emptyEditor()
  for (const [key, sample] of Object.entries(base)) {
    const entry = candidate[key]
    if (Array.isArray(sample)) {
      if (!Array.isArray(entry) || entry.some(row => !row || typeof row !== 'object' || Array.isArray(row))) return false
    } else if (key === 'field_visibility') {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry) || Object.values(entry).some(v => typeof v !== 'boolean')) return false
    } else if (sample === null) {
      if (entry !== null && typeof entry !== 'boolean') return false
    } else if (typeof entry !== typeof sample) return false
  }
  const rows: Record<string, string[]> = { work_experience: ['key','company','role','start_date','end_date','location','description','highlights','gcc_country'], skills:['key','name'], certifications:['key','name','issuer','issue_date','expiry_date'], education:['key','degree','institution','field_of_study','start_year','end_year'], additional_information:['key','label','value'] }
  return Object.entries(rows).every(([key, fields]) => (candidate[key] as Record<string, unknown>[]).every(row => {
    if (!fields.every(field => typeof row[field] === 'string')) return false
    if (row.id !== undefined && typeof row.id !== 'string') return false
    for (const field of ['start_date_precision','end_date_precision','issue_date_precision','expiry_date_precision']) if (row[field] != null && !['year','month','day'].includes(String(row[field]))) return false
    if (key === 'work_experience' && row.end_date_unconfirmed !== undefined && typeof row.end_date_unconfirmed !== 'boolean') return false
    if (key !== 'additional_information') return true
    for (const field of ['category_id','category_name','level']) if (row[field] != null && typeof row[field] !== 'string') return false
    if (row.category_order != null && (typeof row.category_order !== 'number' || !Number.isFinite(row.category_order))) return false
    if (row.category_position != null && !['after_summary','after_experience','after_education','after_skills','after_certifications','end'].includes(String(row.category_position))) return false
    return row.show_on_resume == null || typeof row.show_on_resume === 'boolean'
  }))
}

// ---------------------------------------------------------------------------
// Normalisation helpers
// ---------------------------------------------------------------------------

function emptyEditor(): EditorData {
  return {
    currently_in_gulf: false,
    current_employer: '',
    current_project: '',
    target_job_title: '',
    target_industry: '',
    target_country: '',
    target_company: '',
    full_name: '',
    photo_url: '',
    nationality: '',
    date_of_birth: '',
    passport_type: '',
    passport_validity_date: '',
    visa_status: '',
    visa_transferable: null,
    notice_period: '',
    current_location: '',
    phone: '',
    whatsapp: '',
    email: '',
    linkedin_url: '',
    professional_summary: '',
    has_driving_license: null,
    driving_license_country: '',
    driving_license_category: '',
    driving_license_validity_date: '',
    photo_checklist_confirmed: false,
    degree_attestation: '',
    professional_licence: '',
    saudi_verification: '',
    arabic_level: '',
    field_visibility: { ...DEFAULT_FIELD_VISIBILITY },
    work_experience: [],
    skills: [],
    certifications: [],
    education: [],
    additional_information: [],
  }
}

function str(v: unknown): string {
  return typeof v === 'string' ? v : ''
}

function bool(v: unknown): boolean {
  return typeof v === 'boolean' ? v : false
}

function ws(o: unknown): EditableWork {
  const w = (o ?? {}) as Record<string, unknown>
  return {
    key: uid(),
    id: typeof w.id === 'string' ? w.id : undefined,
    company: str(w.company),
    role: str(w.role),
    // Keep canonical supplied precision; legacy values retain their raw date for unchanged saves.
    start_date: editorDateFact(w.start_date, w.start_date_precision as DatePrecision | null | undefined).value,
    end_date: editorDateFact(w.end_date, w.end_date_precision as DatePrecision | null | undefined).value,
    start_date_precision: editorDateFact(w.start_date, w.start_date_precision as DatePrecision | null | undefined).precision,
    end_date_precision: editorDateFact(w.end_date, w.end_date_precision as DatePrecision | null | undefined).precision,
    end_date_unconfirmed: w.end_date_unconfirmed === true,
    location: str(w.location),
    description: str(w.description),
    highlights: Array.isArray(w.highlights) ? (w.highlights as unknown[]).map(str).join('\n') : '',
    // Pre-filled from the role's own written location when not set (2026-09-23):
    // extraction never set it, so "Abu Dhabi, UAE" roles showed no GCC country.
    // The user sees it and can change it; nothing is inferred from an employer.
    gcc_country: str(w.gcc_country) || (gccCountryFromLocation(str(w.location))?.country ?? ''),
  }
}

function sk(o: unknown): EditableSkill {
  const s = (o ?? {}) as Record<string, unknown>
  return { key: uid(), id: typeof s.id === 'string' ? s.id : undefined, name: str(s.name) }
}

function ce(o: unknown): EditableCert {
  const c = (o ?? {}) as Record<string, unknown>
  return {
    key: uid(),
    id: typeof c.id === 'string' ? c.id : undefined,
    name: str(c.name),
    issuer: str(c.issuer),
    issue_date: editorDateFact(c.issue_date, c.issue_date_precision as DatePrecision | null | undefined).value,
    expiry_date: editorDateFact(c.expiry_date, c.expiry_date_precision as DatePrecision | null | undefined).value,
    issue_date_precision: editorDateFact(c.issue_date, c.issue_date_precision as DatePrecision | null | undefined).precision,
    expiry_date_precision: editorDateFact(c.expiry_date, c.expiry_date_precision as DatePrecision | null | undefined).precision,
  }
}

function ed(o: unknown): EditableEdu {
  const e = (o ?? {}) as Record<string, unknown>
  return {
    key: uid(),
    id: typeof e.id === 'string' ? e.id : undefined,
    degree: str(e.degree),
    institution: str(e.institution),
    field_of_study: str(e.field_of_study),
    start_year: typeof e.start_year === 'number' ? String(e.start_year) : str(e.start_year),
    end_year: typeof e.end_year === 'number' ? String(e.end_year) : str(e.end_year),
  }
}

function ai(o: unknown): EditableAdditional {
  const a = (o ?? {}) as Record<string, unknown>
  return {
    key: uid(),
    id: typeof a.id === 'string' ? a.id : undefined,
    label: str(a.label),
    value: str(a.value),
    category_id: typeof a.category_id === 'string' ? a.category_id : null,
    category_name: typeof a.category_name === 'string' ? a.category_name : null,
    category_order: typeof a.category_order === 'number' ? a.category_order : null,
    category_position: a.category_position as CategoryMetadata['category_position'],
    level: typeof a.level === 'string' ? a.level : '',
    show_on_resume: a.show_on_resume !== false,
  }
}

/** Pre-fix drafts may still be pending in the database. Fix only newly imported project facts. */
function recoverProjectDates(draft: CareerProfileDraft): CareerProfileDraft {
  if (!draft.projects) return draft
  return { ...draft, projects: draft.projects.map(row => {
    const start = importedEditorDateFact(row.start_date, row.start_date_precision)
    const end = importedEditorDateFact(row.end_date, row.end_date_precision)
    return { ...row, start_date: start.value || undefined, end_date: end.value || undefined, start_date_precision: start.precision, end_date_precision: end.precision }
  }) }
}

function editableProject(row: DraftProject | ProfileProject): EditableProject {
  return {
    key: uid(), id: 'id' in row ? row.id : undefined, name: str(row.name), client: str(row.client),
    main_contractor: str(row.main_contractor), project_role: str(row.project_role),
    location: str(row.location), industry: str(row.industry), project_type: str(row.project_type),
    start_date: row.start_date ?? null, end_date: row.end_date ?? null,
    start_date_precision: row.start_date_precision, end_date_precision: row.end_date_precision,
    scope: str(row.scope), responsibilities: str(row.responsibilities),
    technologies: (row.technologies ?? []).join('\n'), equipment: (row.equipment ?? []).join('\n'),
    achievements: (row.achievements ?? []).join('\n'),
    work_experience_id: 'work_experience_id' in row ? row.work_experience_id : null,
  }
}

const GCC_LOCATION =
  /\b(saudi|ksa|riyadh|jeddah|dammam|jubail|khobar|dhahran|yanbu|tabuk|neom|uae|united arab emirates|dubai|abu dhabi|sharjah|ajman|ras al khaimah|fujairah|al ain|qatar|doha|oman|muscat|sohar|salalah|kuwait|bahrain|manama)\b/i

/** Normalise a CareerProfileDraft (extraction handoff) into editor state. */
function fromDraft(d: CareerProfileDraft): EditorData {
  return {
    ...emptyEditor(),
    full_name: str(d.full_name),
    photo_url: str(d.photo_url),
    nationality: str(d.nationality),
    date_of_birth: toDateInputValue(d.date_of_birth),
    passport_type: str(d.passport_type),
    passport_validity_date: toDateInputValue(d.passport_validity_date),
    visa_status: str(d.visa_status),
    visa_transferable: typeof d.visa_transferable === 'boolean' ? d.visa_transferable : null,
    notice_period: str(d.notice_period),
    current_location: str(d.current_location),
    // Pre-set on the review form when the CV places the candidate in the GCC.
    // Extraction itself stays silent on status (see types/careerProfile.ts);
    // the user sees this toggle and can switch it off before saving.
    currently_in_gulf: GCC_LOCATION.test(str(d.current_location)),
    phone: str(d.phone),
    whatsapp: str(d.whatsapp),
    email: str(d.email),
    linkedin_url: str(d.linkedin_url),
    professional_summary: str(d.professional_summary),
    work_experience: (d.work_experience ?? []).map(row => { const job = ws(row); return { ...job, end_date_unconfirmed: !job.end_date && !/\b(present|current|ongoing|to date)\b/i.test(String(row.end_date ?? '')) } }),
    projects: recoverProjectDates(d).projects?.map(editableProject),
    skills: (d.skills ?? []).map(sk),
    certifications: (d.certifications ?? []).map(ce),
    education: (d.education ?? []).map(ed),
    additional_information: organizeCategoryEntries((d.additional_information ?? []).map(ai), () => crypto.randomUUID()),
  }
}

/** Normalise a saved CareerProfileFull (GET) into editor state, preserving ids + visibility. */
function fromFull(p: CareerProfileFull): EditorData {
  return {
    currently_in_gulf: p.currently_in_gulf,
    current_employer: str(p.current_employer),
    current_project: str(p.current_project),
    target_job_title: str(p.target_job_title),
    target_industry: str(p.target_industry),
    target_country: str(p.target_country),
    target_company: str(p.target_company),
    full_name: str(p.full_name),
    photo_url: str(p.photo_url),
    nationality: str(p.nationality),
    date_of_birth: toDateInputValue(p.date_of_birth),
    passport_type: str(p.passport_type),
    passport_validity_date: toDateInputValue(p.passport_validity_date),
    visa_status: str(p.visa_status),
    visa_transferable: typeof p.visa_transferable === 'boolean' ? p.visa_transferable : null,
    notice_period: str(p.notice_period),
    current_location: str(p.current_location),
    phone: str(p.phone),
    whatsapp: str(p.whatsapp),
    email: str(p.email),
    linkedin_url: str(p.linkedin_url),
    professional_summary: str(p.professional_summary),
    has_driving_license: p.has_driving_license ?? null,
    driving_license_country: str(p.driving_license_country),
    driving_license_category: str(p.driving_license_category),
    driving_license_validity_date: str(p.driving_license_validity_date),
    photo_checklist_confirmed: p.photo_checklist_confirmed === true,
    degree_attestation: str(p.degree_attestation),
    professional_licence: str(p.professional_licence),
    saudi_verification: str(p.saudi_verification),
    arabic_level: str(p.arabic_level),
    field_visibility: { ...DEFAULT_FIELD_VISIBILITY, ...(p.field_visibility ?? {}) },
    work_experience: (p.work_experience ?? []).map(ws),
    projects: p.projects?.map(editableProject),
    skills: (p.skills ?? []).map(sk),
    certifications: (p.certifications ?? []).map(ce),
    education: (p.education ?? []).map(ed),
    additional_information: organizeCategoryEntries((p.additional_information ?? []).map(ai), () => crypto.randomUUID()),
  }
}

// ---------------------------------------------------------------------------
// PUT body construction — always the FULL profile object (Unplanned #7).
// Optional nullable parent/child text fields are "" → null; required fields
// must be non-empty or the server 400s. sort_order = list index.
// ---------------------------------------------------------------------------

function optNull(v: string): string | null {
  return v.trim() === '' ? null : v
}

function applyProposedEditorUpdate(editor: EditorData, update: ProposedProfileUpdate, accept: boolean): EditorData {
  const values = accept ? update.after : update.before
  if (!update.table) return {...editor, ...values} as EditorData
  const table = update.table
  const rows = (editor[table] ?? []).map(row => {
    if (row.id !== update.rowId) return row
    const patch: Record<string, unknown> = {}
    for (const [field, value] of Object.entries(values)) {
      patch[field] = field.endsWith('_precision') ? value : field === 'end_date_unconfirmed' ? value : ['highlights', 'technologies', 'equipment', 'achievements'].includes(field) ? (Array.isArray(value) ? value.join('\n') : str(value)) : value == null ? '' : typeof value === 'number' ? String(value) : value
    }
    for (const field of ['start_date','end_date','issue_date','expiry_date']) if (field in values) {
      const fact = editorDateFact(values[field], values[`${field}_precision`] as DatePrecision | null | undefined)
      patch[field] = fact.value; patch[`${field}_precision`] = fact.precision
    }
    return {...row,...patch}
  })
  return {...editor,[table]:rows} as EditorData
}

function invalidEditorDates(e: EditorData): Array<{field: string; sectionId: string}> {
  return [
    ...e.work_experience.flatMap((row, index) => (['start_date','end_date'] as const).filter(field => editorDateInvalid(row[field], row[`${field}_precision`])).map(field => ({field: `work_experience.${index}.${field}`, sectionId: 'sec_work_experience'}))),
    ...(e.projects ?? []).flatMap((row, index) => (['start_date','end_date'] as const).filter(field => editorDateInvalid(row[field] ?? '', row[`${field}_precision`])).map(field => ({field: `projects.${index}.${field}`, sectionId: 'sec_projects'}))),
    ...e.certifications.flatMap((row, index) => (['issue_date','expiry_date'] as const).filter(field => editorDateInvalid(row[field], row[`${field}_precision`])).map(field => ({field: `certifications.${index}.${field}`, sectionId: 'sec_certifications'}))),
  ]
}

function buildPutBody(e: EditorData): Record<string, unknown> {
  const parent: Record<string, unknown> = {
    currently_in_gulf: e.currently_in_gulf,
    current_employer: optNull(e.current_employer),
    current_project: optNull(e.current_project),
    // Optional since migration 042 — empty becomes null, like target_country.
    target_job_title: optNull(e.target_job_title),
    target_industry: optNull(e.target_industry),
    // optNull, not the raw value — same treatment as target_company. Without
    // this, leaving the field unselected sends '' (fails enum validation
    // server-side) instead of null (now valid, migration 030).
    target_country: optNull(e.target_country),
    target_company: optNull(e.target_company),
    full_name: e.full_name,
    photo_url: optNull(e.photo_url),
    nationality: optNull(e.nationality),
    date_of_birth: optNull(e.date_of_birth),
    passport_type: (e.passport_type as PassportType) || null,
    passport_validity_date: optNull(e.passport_validity_date),
    visa_status: optNull(e.visa_status),
    visa_transferable: e.visa_transferable,
    notice_period: optNull(e.notice_period),
    current_location: optNull(e.current_location),
    phone: e.phone,
    whatsapp: optNull(e.whatsapp),
    email: e.email,
    linkedin_url: optNull(e.linkedin_url),
    professional_summary: optNull(e.professional_summary),
    has_driving_license: e.has_driving_license,
    driving_license_country: optNull(e.driving_license_country),
    driving_license_category: optNull(e.driving_license_category),
    driving_license_validity_date: optNull(e.driving_license_validity_date),
    photo_checklist_confirmed: e.photo_url ? e.photo_checklist_confirmed : null,
    degree_attestation: optNull(e.degree_attestation),
    professional_licence: optNull(e.professional_licence),
    saudi_verification: optNull(e.saudi_verification),
    arabic_level: optNull(e.arabic_level),
    field_visibility: e.field_visibility,
  }

  const work_experience: Array<Record<string, unknown>> = e.work_experience.map((w, i) => {
    const row: Record<string, unknown> = {
      company: w.company,
      role: w.role,
      ...editorDatePayload('start_date', w.start_date, w.start_date_precision),
      ...editorDatePayload('end_date', w.end_date, w.end_date_precision),
      end_date_unconfirmed: !w.end_date && w.end_date_unconfirmed === true,
      location: optNull(w.location),
      description: optNull(w.description),
      highlights:
        w.highlights
          .split('\n')
          .map((h) => h.trim())
          .filter((h) => h !== '').length > 0
          ? w.highlights.split('\n').map((h) => h.trim()).filter((h) => h !== '')
          : null,
      gcc_country: optNull(w.gcc_country),
      sort_order: i,
    }
    if (w.id) row.id = w.id
    else if (e.projects?.some(project => project.work_experience_id === w.key)) row.id = w.key
    return row
  })

  const skills = e.skills.map((s, i) => {
    const row: Record<string, unknown> = { name: s.name, sort_order: i }
    if (typeof s.id === 'string' && s.id !== '') row.id = s.id
    return row
  })

  const certifications = e.certifications.map((c, i) => {
    const row: Record<string, unknown> = {
      name: c.name,
      issuer: optNull(c.issuer),
      ...editorDatePayload('issue_date', c.issue_date, c.issue_date_precision),
      ...editorDatePayload('expiry_date', c.expiry_date, c.expiry_date_precision),
      sort_order: i,
    }
    if (typeof c.id === 'string' && c.id !== '') row.id = c.id
    return row
  })

  const education = e.education.map((x, i) => {
    const row: Record<string, unknown> = {
      degree: x.degree,
      institution: x.institution,
      field_of_study: optNull(x.field_of_study),
      start_year: x.start_year.trim() === '' ? null : Number(x.start_year),
      end_year: x.end_year.trim() === '' ? null : Number(x.end_year),
      sort_order: i,
    }
    if (typeof x.id === 'string' && x.id !== '') row.id = x.id
    return row
  })

  const additional_information = organizeCategoryEntries(e.additional_information, () => crypto.randomUUID()).map((a, i) => {
    const row: Record<string, unknown> = { label: a.label, value: a.value, sort_order: i, category_id: a.category_id ?? null, category_name: a.category_name ?? null, category_order: a.category_order ?? 0, category_position: a.category_position ?? 'end', level: a.level || null, show_on_resume: a.show_on_resume !== false }
    if (typeof a.id === 'string' && a.id !== '') row.id = a.id
    return row
  })

  const projects = e.projects?.map(({ key, technologies, equipment, achievements, ...project }, sort_order) => {
    const lines = (text: string) => text.split('\n').map(item => item.trim()).filter(Boolean)
    const job = e.work_experience.find(row => (row.id ?? row.key) === project.work_experience_id)
    return { ...project, sort_order, ...editorDatePayload('start_date', project.start_date ?? '', project.start_date_precision),
      ...editorDatePayload('end_date', project.end_date ?? '', project.end_date_precision), technologies: lines(technologies), equipment: lines(equipment),
      achievements: lines(achievements), work_experience_id: job ? job.id ?? job.key : null }
  })
  return { ...parent, ...(projects && { projects }), work_experience, skills, certifications, education, additional_information }
}

// ---------------------------------------------------------------------------
// Supplied contact format validation (blank details can be added later; validate
// so the user gets a readable error instead of a bare server 400).
// ---------------------------------------------------------------------------

// target_country deliberately absent (migration 030, founder decision
// 2026-08-10) — it never actually changed CV format or generation
// behavior, so requiring it was misleading. It's still an editable field
// below and still contributes to the readiness score if filled
// (lib/readiness.ts), same standing as target_company and current_location.
// target_job_title / target_industry are optional since migration 042 — a resume
// does not state the job you are aiming for, so the profile can save (and
// auto-save after extraction) without them. They are set later, per optimization.

function requiredMissing(e: EditorData): Array<{ key: keyof EditorData; label: string }> {
  const missing: Array<{ key: keyof EditorData; label: string }> = []
  if (e.email.trim() && !validProfileEmail(e.email)) missing.push({ key: 'email', label: 'Valid email address' })
  if (e.phone.trim() && !validProfilePhone(e.phone)) missing.push({ key: 'phone', label: 'Valid phone number' })
  return missing
}

// ---------------------------------------------------------------------------
// Category-aware nudge copy (docs/USER_FLOW.md Step 4). The mockup shows the
// "currently in the Gulf" variant verbatim; the other categories get analogous
// copy grounded in what that category's readiness rewards.
// ---------------------------------------------------------------------------

const CATEGORY_COPY: Record<ReadinessCategory, { highlight: string; rest: string }> = {
  currently_in_gulf: {
    highlight: 'currently in the Gulf',
    rest: 'give employers a clearer picture when visa and notice details are complete.',
  },
  fresher: {
    highlight: 'just starting out',
    rest: 'read more clearly when skills and education are complete.',
  },
  returner: {
    highlight: 'returning to the Gulf',
    rest: 'read more clearly when earlier Gulf work history is complete.',
  },
  experienced_not_in_gulf: {
    highlight: 'experienced outside the Gulf',
    rest: 'read more clearly when work experience is complete.',
  },
}

// ---------------------------------------------------------------------------
// Small presentational helpers
// ---------------------------------------------------------------------------

/**
 * A section of the Career Profile form.
 *
 * `helper` is the guided remark shown under the title — one short line saying
 * what to put in this block and what makes it useful to a Gulf recruiter. It
 * renders on `ink-400-dark`, a real token, rather than an opacity wash of the
 * body colour (the whole file used `text-ink/55` and similar, which
 * is what made the guidance hard to read against the card).
 *
 * `optional` marks blocks a user can legitimately skip, so required vs
 * optional is visible at section level instead of guessed field by field.
 */
/**
 * The primary way to add another row to a list section.
 *
 * Full width, dashed, and sitting directly under the last row — the place the
 * user's eye already is when they finish one entry. The previous control was an
 * 11px text link in the section header with no minimum touch target, which is
 * why adding a second job or degree was easy to miss entirely.
 */
function AddRowButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-ctl border border-dashed border-line-strong px-4 py-3 type-helper font-semibold text-teal transition-colors hover:border-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal focus-visible:ring-offset-2 focus-visible:ring-offset-white"
    >
      <span aria-hidden="true" className="type-label leading-none">
        +
      </span>
      {label}
    </button>
  )
}

/**
 * The points chip shown at the right of a section heading.
 *
 * `earned`/`total` are computed live from lib/readiness.ts for THIS user's
 * category — never hard-coded. That is not pedantry: the weights genuinely
 * differ per category (Education is 30 points to a fresher and 5 to someone
 * already in the Gulf; Visa readiness is 0 to a fresher and 40 in-Gulf), so a
 * fixed "+30 points" label would be wrong for most people looking at it.
 *
 * A section worth nothing shows "Not scored" rather than "+0 points", because
 * "0" reads as a bug or as "worthless" — several unscored sections (summary,
 * licence) still materially affect the CV the user gets out.
 */
function PointsChip({ earned, total }: { earned: number; total: number }) {
  if (total === 0) {
    return (
      <span className="shrink-0 whitespace-nowrap rounded-full border border-line-strong px-2.5 py-1 type-caption font-semibold text-ink-muted">
        Optional
      </span>
    )
  }
  const complete = earned >= total
  // Two states, two colours. Both used to be teal, so "Done" and "+12 pts"
  // looked like the same kind of label. Points still on offer are gold — the
  // colour of doing something; finished is the status green.
  //   gold-ink on gold-soft 4.83 · ok on ok-soft 5.18
  return (
    <span
      className={cn(
        'shrink-0 whitespace-nowrap rounded-full px-2.5 py-1 type-caption font-semibold tabular-nums',
        complete ? 'bg-ok-soft text-ok' : 'bg-gold-soft text-gold-ink'
      )}
    >
      {complete ? 'Done' : `+${total - earned} pts`}
    </span>
  )
}

/**
 * One step of the Career Profile form — a collapsible block.
 *
 * WHY THIS COLLAPSES NOW. Earlier revisions kept all nine sections expanded,
 * on the reasoning that collapsing hides fields the user still has to fill and
 * buries validation errors. That reasoning was wrong for this form: expanded,
 * the page renders roughly 750 lines of inputs at once, and the founder's
 * feedback — twice — was that it reads as complicated regardless of how good
 * the per-field guidance is. The volume itself was the problem.
 *
 * The compromise that keeps the original concern honest: collapsing hides the
 * INPUTS but never the STATE. Every closed row still shows its number, name,
 * one-line purpose, how many rows it contains, and exactly how many points are
 * still available in it. So the user can always see what is left to do across
 * the whole form — which is the thing that was actually at risk — while only
 * ever facing one block's fields at a time.
 *
 * Closed, the nine rows fit roughly a screen and a half: the entire job, legible
 * at a glance. That is the difference between "this is a wall of inputs" and
 * "there are nine things and I am on number three."
 */
function CardSection({
  id,
  step,
  title,
  helper,
  badge,
  action,
  earned,
  total,
  open,
  onToggle,
  accent,
  status,
  validationState,
  validationMessage,
  sourceState,
  onConfirmSection,
  inline,
  children,
}: {
  id?: string
  step: number
  title: string
  helper?: string
  badge?: string
  action?: React.ReactNode
  earned?: number
  total?: number
  /** Complete / Needs attention / Missing / Optional — see sectionStatuses. */
  status?: SectionStatus
  validationState?: 'attention' | 'resolved'
  validationMessage?: string
  sourceState?: string
  onConfirmSection?: () => void
  inline?: boolean
  open: boolean
  onToggle: () => void
  /** This block's identity colour. See SECTION_ACCENT. */
  accent?: { text: string; chip: string; rule: string }
  children: React.ReactNode
}) {
  const panelId = `${id ?? `step-${step}`}-panel`
  if (inline) return <div id={id} tabIndex={-1} data-profile-editor-panel className="min-w-0 scroll-mt-28 outline-none">
    {helper ? <p className="mb-3 type-helper text-ink-soft">{helper}</p> : null}
    {action ? <div className="ui-action-group mb-3">{action}</div> : null}
    {children}
  </div>
  const done = status ? status === 'complete' : typeof total === 'number' && total > 0 && (earned ?? 0) >= total
  return (
    <Card
      id={id}
      data-guided-validation={validationState}
      data-profile-editor-section
      tone="light"
      className="flex scroll-mt-24 flex-col overflow-hidden p-0"
    >
      <h2>
        <button
          type="button"
          onClick={onToggle}
          aria-expanded={open}
          aria-controls={panelId}
          data-profile-section-toggle
          className="flex w-full items-center gap-2.5 px-3 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-teal sm:px-4"
        >
          {/* Step marker — a tick once the block is complete, so progress is
              readable from the numbers column alone without reading any text. */}
          <span
            className={cn(
              'flex size-8 shrink-0 items-center justify-center rounded-full type-helper font-semibold tabular-nums',
              onConfirmSection && 'hidden',
              done || open
                // Open or finished, the marker is `signal`: the one colour that
                // means "this is where you are acting".
                ? 'bg-teal text-white'
                // Closed, it carries the block's own hue, so the numbers column
                // alone tells you which block is which.
                : (accent?.chip ?? 'bg-canvas text-ink-muted')
            )}
            aria-hidden="true"
          >
            {done ? '✓' : step}
          </span>

          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  'type-card break-words',
                  // Open, the title is plain graphite — you are reading the
                  // block, not looking for it. Closed, it is its own colour so
                  // you can find it again.
                  open ? 'text-ink' : (accent?.text ?? 'text-ink'),
                )}
              >
                {title}
              </span>
              {sourceState ? <span className="rounded-full bg-ok-soft px-2 py-1 type-caption font-medium text-ok">{sourceState}</span> : null}
              {badge ? (
                <span className="rounded-[5px] bg-canvas px-1.5 py-0.5 type-caption font-semibold uppercase tracking-wider text-ink-soft">
                  {badge}
                </span>
              ) : null}
              {/* Phones: the status sits beside the title, so the helper
                  below gets the card's full width instead of a narrow column
                  (2026-09-29 — helpers were wrapping to five short lines). */}
              {status ? (
                <span className="sm:hidden">
                  <StatusChip status={status} />
                </span>
              ) : null}
            </span>
            {helper && !onConfirmSection ? (
              <span
                className={cn(
                  // Never clipped. At one line every helper ended "Passport,
                  // visa and contact..."; at two, a measured 8 of 9 still did.
                  // A sentence that stops mid-word reads as unfinished, and
                  // these are each one sentence — the card can afford it.
                  'type-caption leading-relaxed text-ink-muted'
                )}
              >
                {helper}
              </span>
            ) : null}
          </span>

          <span className="flex shrink-0 items-center gap-2">
            {status ? (
              <span className="hidden sm:inline-flex">
                <StatusChip status={status} />
              </span>
            ) : typeof total === 'number' ? (
              <PointsChip earned={earned ?? 0} total={total} />
            ) : null}
            <span
              aria-hidden="true"
              className={cn(
                'type-caption text-ink-muted transition-transform',
                open && 'rotate-180'
              )}
            >
              ▾
            </span>
          </span>
        </button>
      </h2>
      {validationState ? <p role="status" className={cn('px-4 pb-3 type-helper', validationState === 'attention' ? 'text-alert' : 'text-ok')}>{validationState === 'resolved' ? 'The highlighted checks are resolved.' : validationMessage}</p> : null}

      {open ? (
        <div id={panelId} data-profile-editor-panel className="px-3 py-3 sm:px-4">
          {action ? <div className="ui-action-group mb-4">{action}</div> : null}
          {children}
          {onConfirmSection ? <Button type="button" variant="secondary" size="sm" className={profileFormStyles.confirmSection} onClick={onConfirmSection}>{sourceState === 'Confirmed' ? 'Section confirmed' : 'Confirm section'}</Button> : null}
        </div>
      ) : null}
    </Card>
  )
}

/**
 * Which scored readiness fields each form section is responsible for.
 *
 * This mapping is needed because the readiness groups and the form's blocks are
 * not 1:1 — the "Contact & target" group is split across two sections (targets
 * live in Status & target, contact details in Identity), and the whole Visa
 * readiness group sits inside Identity & contact. Sections with no entry here
 * are genuinely unscored and render "Optional".
 */
const SECTION_FIELDS: Record<string, readonly string[]> = {
  sec_status: ['target_job_title', 'target_country', 'target_industry', 'target_company'],
  sec_identity: [
    'full_name',
    'phone',
    'email',
    'current_location',
    'visa_status',
    'visa_transferable',
    'notice_period',
    'passport_validity_date',
    'nationality',
    'whatsapp',
    'photo_checklist_confirmed',
    'degree_attestation',
    'professional_licence',
    'saudi_verification',
    'arabic_level',
  ],
  sec_summary: ['professional_summary'],
  sec_license: ['has_driving_license', 'driving_license_country', 'driving_license_category', 'driving_license_validity_date'],
  sec_additional: ['additional_information'],
  sec_work_experience: ['work_experience'],
  sec_education: ['education'],
  sec_skills: ['skills'],
  sec_certifications: ['certifications'],
  sec_projects: ['projects'],
}

/**
 * SECTION IDENTITY — one colour per block of this form.
 *
 * Founder request 2026-09-09: nine identical black headings made a long form
 * hard to navigate. A colour per block means you can tell where you are
 * without reading, and find your way back to a block you half-filled.
 *
 * A DELIBERATE EXCEPTION to Blueprint's one-accent rule, and it holds only
 * because these mean exactly one thing: WHICH BLOCK THIS IS. Never an action,
 * never a status, never a value. `signal` stays the only colour that means
 * "do this" — which is why the title turns to `signal` when a block is open,
 * and to its own hue when it is not.
 *
 * WHAT IS NOT COLOURED, on purpose: every field label, every value, every
 * helper line. Colouring what a person reads and types works against the
 * reading this is meant to help.
 *
 * Written as whole class strings rather than composed at runtime — Tailwind
 * only emits classes it can see literally in the source, and a template
 * literal here would compile to nothing at all.
 */
const SECTION_ACCENT = { text: 'text-ink', chip: 'bg-teal-soft text-teal', rule: 'border-l-teal/20' }

const FORM_SECTIONS: ReadonlyArray<{ id: string; label: string }> = [
  { id: 'sec_status', label: 'Gulf Preferences & Availability' },
  { id: 'sec_identity', label: 'Personal & Contact Details' },
  { id: 'sec_license', label: 'Professional Licences & Approvals' },
  { id: 'sec_summary', label: 'Professional Summary / Career Objective' },
  { id: 'sec_work_experience', label: 'Work experience' },
  { id: 'sec_education', label: 'Education & Qualifications' },
  { id: 'sec_skills', label: 'Skills & Tools' },
  { id: 'sec_certifications', label: 'Certifications & Training' },
  { id: 'sec_projects', label: 'Projects' },
  { id: 'sec_additional', label: 'Specialist blocks & custom sections' },
]

// Both are the shared `.field` control (globals.css). They were hand-written
// copies with a 1.64:1 edge — the "all boxes black and white" the founder saw.
const selectClass = 'field'
const textareaClass = 'field'

function ConfirmToggle({
  id,
  label,
  hint,
  checked,
  onChange,
}: {
  id: string
  label: string
  hint?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  // Sits in its own tinted row. Bare on the card, a yes/no switch read as one
  // more line of text between two boxes, easy to scroll past unanswered.
  return (
    <div id={id} className="flex items-center justify-between gap-3 rounded-ctl border border-line bg-canvas px-3.5 py-2.5">
      <div className="flex flex-col gap-0.5">
        <span className="field-label">{label}</span>
        {hint ? <span className="field-hint">{hint}</span> : null}
      </div>
      <Toggle checked={checked} onCheckedChange={onChange} aria-label={label} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Main screen
// ---------------------------------------------------------------------------

function ProfileScreen() {
  const router = useRouter()
  const pathname = usePathname()
  const isReviewRoute = pathname === '/profile/review'
  const isImportRoute = pathname === '/profile/import'
  const [reviewEditing, setReviewEditing] = useState(false)
  const searchParams = useSearchParams()
  // Deep-link intent from the dashboard nudge / CTA (?import=upload|paste) so the
  // matching panel opens on arrival. Absent → the import row shows just its buttons.
  const importParam = searchParams.get('import')
  const initialImportMode = importParam === 'upload' ? 'upload' : importParam === 'paste' ? 'paste' : 'idle'
  const requestedView = viewFromParams(searchParams)
  const [manualEntry, setManualEntry] = useState(searchParams.get('manual') === '1')
  const [importProcessing, setImportProcessing] = useState(false)

  // ---- Moving between the screens (see PROFILE_VIEWS) -----------------------
  // pushState, not router.push: Next syncs useSearchParams with the native
  // history API without a server round trip, and the editor stays mounted.
  const showView = useCallback(
    (next: ProfileView) => {
      if (importProcessing) return
      if (next !== requestedView) window.history.pushState(null, '', `${isReviewRoute ? '/profile/review' : '/profile'}?view=${next}`)
    },
    [requestedView, isReviewRoute, importProcessing],
  )

  const [editor, setEditor] = useState<EditorData | null>(null)
  const [inlineSection, setInlineSection] = useState<string | null>(null)
  const [inlineSaved, setInlineSaved] = useState<string | null>(null)
  const dismissInline = useCallback((id: string) => {
    setInlineSection(null)
    requestAnimationFrame(() => {
      const trigger = document.getElementById(`edit-saved-${id}`)
      trigger?.scrollIntoView({ block: 'nearest', behavior: 'instant' })
      trigger?.focus({ preventScroll: true })
    })
  }, [])
  const [checkedSections, setCheckedSections] = useState<Record<string, string>>({})
  const [activeReviewSection, setActiveReviewSection] = useState('sec_identity')
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({})
  const [reviewSourceFile, setReviewSourceFile] = useState<File | string | null>(null)
  const [reviewSourceIdentity, setReviewSourceIdentity] = useState<ReviewSourceIdentity | null>(null)
  const [reviewSourceKind, setReviewSourceKind] = useState<'original' | 'reference' | 'extracted'>('extracted')
  const [reviewSourceUrl, setReviewSourceUrl] = useState<string | null>(null)
  const [mergeOrigin, setMergeOrigin] = useState<{existing: CareerProfileFull; draft: CareerProfileDraft} | null>(null)
  const [mergeMode, setMergeMode] = useState<'add' | 'updates'>('add')
  const [mergeChoices, setMergeChoices] = useState<string[]>([])
  const [ambiguousChoices, setAmbiguousChoices] = useState<Record<number, 'keep' | 'add'>>({})
  const [rowNotice, setRowNotice] = useState('')
  const removedRowRef = useRef<{table:'work_experience'|'education'|'skills'|'certifications';row:EditableWork|EditableEdu|EditableSkill|EditableCert;index:number}|null>(null)
  const reattachSourceRef = useRef<HTMLInputElement>(null)
  const retainReviewSource = useCallback(async (source: File | string) => {
    setReviewSourceFile(source)
    setReviewSourceKind('original')
    try {
      const bytes = typeof source === 'string' ? new TextEncoder().encode(source) : new Uint8Array(await source.arrayBuffer())
      setReviewSourceIdentity({digest: await digestSource(bytes), size: bytes.byteLength})
    } catch { setReviewSourceIdentity(null) }
  }, [])
  useEffect(() => {
    if (!(reviewSourceFile instanceof File)) { setReviewSourceUrl(null); return }
    const url = URL.createObjectURL(reviewSourceFile)
    setReviewSourceUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [reviewSourceFile])

  // Jobs that just received ticked typical duties keep the card for its "press Save" note.
  const [dutiesAdded, setDutiesAdded] = useState<ReadonlySet<string>>(() => new Set())
  const [loaded, setLoaded] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  // Imported facts use this same editor and require explicit review acknowledgement.
  const [reviewingImport, setReviewingImport] = useState(false)
  // Intake is a presentation of the same editing session, not a switch to
  // the read-only summary. Keep unsaved facts and staged photos in memory.
  const view = reviewingImport || isImportRoute || importProcessing || Boolean(importParam) ? 'details' : requestedView
  const [acknowledgedReview, setAcknowledgedReview] = useState<string | null>(null)
  const [showImportIssues, setShowImportIssues] = useState(false)
  const importIssueRef = useRef<HTMLElement>(null)
  const [photoChange, setPhotoChange] = useState<File | null | undefined>(undefined)
  const [photoPreview, setPhotoPreview] = useState<string | null>(null)
  const savedSnapshotRef = useRef<EditorData | null>(null)
  useEffect(() => {
    if (!(photoChange instanceof File)) { setPhotoPreview(null); return }
    const url = URL.createObjectURL(photoChange)
    setPhotoPreview(url)
    return () => URL.revokeObjectURL(url)
  }, [photoChange])
  const [submitting, setSubmitting] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  // Computed employment gaps from GET /api/profile (TASK-067). Read-only,
  // display-only, never scored — see lib/employmentGaps.ts's header.
  const [employmentGaps, setEmploymentGaps] = useState<EmploymentGap[]>([])
  const [employmentGapsStatus, setEmploymentGapsStatus] = useState<'known'|'insufficient_precision'>('known')
  // Claimed anonymous scan result (TASK-070) — one-time "welcome back" banner.
  // null = never claimed / already dismissed.
  const [claimedScan, setClaimedScan] = useState<AtsScoreResult | null>(null)
  // The CV reader's "please check" list for the draft just loaded
  // (lib/resumeParse, 2026-10-01). Empty = nothing to show.
  const [parseNotes, setParseNotes] = useState<ParseWarning[]>([])
  const [importReview, setImportReview] = useState<ImportReview | null>(null)
  useEffect(() => {
    if (!reviewingImport || !importReview?.currentRoles?.length) return
    const current = new Set(importReview.currentRoles)
    setEditor(previous => previous && ({ ...previous, work_experience: previous.work_experience.map(job => current.has(currentRoleFingerprint(job)) && !job.end_date ? { ...job, end_date_unconfirmed: false } : job) }))
  }, [importReview, reviewingImport])
  const reviewPersistedRef = useRef(false)
  const originalReviewRef = useRef<EditorData | null>(null)
  const recoverySourceRef = useRef<string | null>(null)
  const recoveryImportRef = useRef<string | null>(null)
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null)
  // Only a matching server import can unlock recovery; a browser checkpoint
  // alone can never create a review or bypass returning-user merge protection.
  useEffect(() => {
    if (!reviewingImport || !editor || !loaded || loadError || reviewPersistedRef.current) return
    const importId = importReview?.id
    if (!importId) {
      if (!originalReviewRef.current) originalReviewRef.current = editor
      setRecoveryNotice('Recovery of edited selections is unavailable for this review. Keep this tab open until you save.')
      return
    }
    if (recoveryImportRef.current !== importId) {
      const body = buildPutBody(originalReviewRef.current ?? editor)
      // First-profile guest choices are overlaid only on the initial handoff.
      // The matching import id is authoritative for those local context fields.
      if (!savedVersionRef.current) { delete body.target_country; delete body.target_job_title; delete body.currently_in_gulf }
      const source = reviewSource(body)
      const restored = readReviewRecovery(reviewStorage(), importId, savedVersionRef.current, source, isReviewEditor)
      if (!restored) clearReviewRecovery(reviewStorage())
      originalReviewRef.current = restored?.original ?? originalReviewRef.current ?? editor
      recoverySourceRef.current = source
      recoveryImportRef.current = importId
      setRecoveryNotice(null)
      if (restored) {
        setEditor(restored.editor)
        if (restored.presentation) {
          setMergeMode(restored.presentation.importMode === 'updates' ? 'updates' : 'add')
          setMergeChoices(restored.presentation.selectedUpdateIds)
          setAmbiguousChoices(restored.presentation.ambiguousWorkChoices)
          if (restored.presentation.openSectionId) {setOpenSections({[restored.presentation.openSectionId]:true});setActiveReviewSection(restored.presentation.openSectionId)}
        }
        if (restored.scan && typeof restored.scan === 'object' && 'overall_score' in restored.scan) setClaimedScan(restored.scan as AtsScoreResult)
        setAcknowledgedReview(null)
        setRecoveryNotice('Your unsaved review was restored in this tab. Check the details and confirm again before saving.')
        return
      }
    }
    const saved = writeReviewRecovery(reviewStorage(), { importId, savedVersion: savedVersionRef.current, source: recoverySourceRef.current!, original: originalReviewRef.current!, editor, scan: claimedScan, presentation: {importMode: mergeOrigin ? mergeMode : 'add', selectedUpdateIds: mergeChoices, openSectionId:activeReviewSection, ambiguousWorkChoices: ambiguousChoices} })
    if (!saved) setRecoveryNotice('Review recovery is unavailable in this browser. Keep this tab open until you save.')
  }, [reviewingImport, editor, loaded, loadError, importReview?.id, claimedScan, mergeOrigin, mergeMode, mergeChoices, openSections, activeReviewSection, ambiguousChoices])

  useEffect(() => {
    if (!reviewingImport) return
    setOpenSections(previous => ({...previous, sec_identity: true}))
    setReviewEditing(true)
  }, [reviewingImport])
  useEffect(() => {
    const importId = importReview?.id
    if (!reviewingImport || !importId) return
    try {
      const key = REVIEW_RECOVERY_KEY + ':source'
      if (reviewSourceIdentity && reviewSourceKind === 'original') {
        sessionStorage.setItem(key, JSON.stringify({importId, identity: reviewSourceIdentity}))
      } else if (!reviewSourceIdentity && !reviewSourceFile) {
        const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null')
        if (stored?.importId === importId && typeof stored.identity?.digest === 'string' && Number.isSafeInteger(stored.identity?.size)) setReviewSourceIdentity(stored.identity)
      }
    } catch { /* Source identity unavailable: reattachments are reference files. */ }
  }, [reviewingImport, importReview?.id, reviewSourceIdentity, reviewSourceKind, reviewSourceFile])
  const reviewRequest = useRef(0)
  const refreshImportReview = useCallback(() => {
    const request = ++reviewRequest.current
    fetch('/api/profile/import-review', { cache: 'no-store' }).then(r => r.ok ? r.json() : null)
      .then(body => { if (request === reviewRequest.current && body?.review?.version === 1) setImportReview(body.review) }).catch(() => {})
  }, [])
  useEffect(() => { refreshImportReview() }, [refreshImportReview])
  /**
   * An uploaded resume waiting for the user's decision (TASK-133). Non-null
   * only when a draft arrived AND a real saved profile already exists —
   * nothing is written to the editor until they choose add or replace.
   */
  const [pendingDraft, setPendingDraft] = useState<{
    draft: CareerProfileDraft
    existing: CareerProfileFull
  } | null>(null)
  useEffect(() => {
    if ((reviewingImport || pendingDraft) && !isReviewRoute) window.history.replaceState(null, '', '/profile/review')
  }, [reviewingImport, pendingDraft, isReviewRoute])
  const didInit = useRef(false)
  // The profile version this editor holds; null until one has been loaded or saved.
  const savedVersionRef = useRef<string | null>(null)

  // ---- Initial load: draft handoff, else GET existing, else empty ----------
  useEffect(() => {
    if (didInit.current) return
    didInit.current = true

    // CLAIMED_SCAN_RESULT_KEY — one-time "welcome back" handoff (TASK-070).
    // Reads and clears it here regardless of the draft branch below, so the
    // banner can show even if the companion profile-draft half of the handoff
    // is somehow absent. Same one-time contract as CAREER_PROFILE_DRAFT_KEY:
    // the key is always cleared once read, never left to re-show on reload.
    const claimedRaw = reviewStorage()?.getItem(CLAIMED_SCAN_RESULT_KEY)
    if (claimedRaw) {
      try {
        const parsed = JSON.parse(claimedRaw) as { atsScore?: unknown }
        const s = parsed?.atsScore
        if (s && typeof s === 'object' && !Array.isArray(s) && 'overall_score' in s) {
          setClaimedScan(s as AtsScoreResult)
        }
      } catch {
        /* corrupt payload — just show nothing, key is still cleared below */
      }
      reviewStorage()?.removeItem(CLAIMED_SCAN_RESULT_KEY)
    }

    const raw = reviewStorage()?.getItem(CAREER_PROFILE_DRAFT_KEY)
    if (raw) {
      let draft: CareerProfileDraft | null = null
      try {
        draft = JSON.parse(raw) as CareerProfileDraft
      } catch {
        /* corrupt JSON — fall through to the plain GET below */
      }

      if (draft) {
        // TASK-024 contract: read AND clear the handoff key on success.
        reviewStorage()?.removeItem(CAREER_PROFILE_DRAFT_KEY)
        try {
          const notes = JSON.parse(reviewStorage()?.getItem(CAREER_PROFILE_PARSE_NOTES_KEY) ?? '[]')
          if (Array.isArray(notes)) setParseNotes(notes as ParseWarning[])
        } catch {
          /* no notes — nothing to show */
        }
        reviewStorage()?.removeItem(CAREER_PROFILE_PARSE_NOTES_KEY)

        // ASK BEFORE WRITING (TASK-133). This used to load the draft alone and
        // return — so a returning user who uploaded a newer CV had their saved
        // profile silently replaced on the next save, losing everything a
        // resume cannot state (visa status, notice period, driving licence,
        // target role) plus anything they had typed by hand. Now: if there is
        // an existing profile, the user chooses. If there isn't, nothing has
        // changed — first-time upload goes straight into the editor.
        const capturedDraft = draft
        fetch('/api/profile', { cache: 'no-store' })
          .then((res) => { if (res.status === 404) return null; if (!res.ok) throw new Error('Profile lookup failed'); return res.json() })
          .then((data) => {
            const saved = data as CareerProfileFull | null
            savedSnapshotRef.current = saved ? fromFull(saved) : emptyEditor()
            if (!hasSavedProfileContent(saved)) {
              const initial = fromDraft(capturedDraft)
              // Reuse explicit guest choices only for a new profile. Never overwrite
              // an existing profile or change historical job titles.
              try {
                const intake=JSON.parse(reviewStorage()?.getItem(INTAKE_KEY)??'null')
                const choices = intake?.context ?? JSON.parse(reviewStorage()?.getItem('gulf_readiness_answers') ?? 'null')
                if (choices && typeof choices === 'object') {
                  const countries: Record<string, string> = { 'Saudi Arabia': 'saudi_arabia', 'United Arab Emirates': 'uae', Qatar: 'qatar', Kuwait: 'kuwait', Oman: 'oman', Bahrain: 'bahrain' }
                  if (typeof choices.targetCountry === 'string') initial.target_country = countries[choices.targetCountry] ?? choices.targetCountry
                  const profession=choices.profession??choices.targetJobTitle
                  if (typeof profession === 'string') initial.target_job_title = profession.trim().slice(0,120)
                  if(typeof choices.currentlyInGulf==='boolean')initial.currently_in_gulf=choices.currentlyInGulf
                }
              } catch { /* The draft remains usable if the handoff is unavailable. */ }
              setEditor(initial)
              // Keep first-time extracted data separate until review confirmation.
              setReviewingImport(true)
              setLoaded(true)
              return
            }
            setPendingDraft({ draft: recoverProjectDates(capturedDraft), existing: saved as CareerProfileFull })
            setHasSavedProfile(true)
            savedVersionRef.current = versionOf(saved)
            setLoaded(true)
          })
          .catch(() => {
            // Could not check for an existing profile. Do NOT assume there is
            // none — that assumption is exactly what causes the silent wipe.
            // Offering only the draft would be the dangerous default, so fail
            // toward the choice screen with replace unavailable.
            setEditor(fromDraft(capturedDraft))
            setReviewingImport(true)
            setLoadError('We could not check your existing profile. Reload before confirming to protect saved details.')
            setLoaded(true)
          })
        return
      }
    }

    // No draft handoff → load the saved profile (returning user) AND any CV
    // reading still waiting for a decision (2026-09-11, migration 047). A 404
    // profile means start-from-scratch with nothing saved → empty editor.
    const pendingRequest: Promise<{ draft: CareerProfileDraft; report?: { warnings?: ParseWarning[]; review?: ImportReview } | null } | null> = fetch(
      '/api/profile/pending-draft',
      { cache: 'no-store' },
    )
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => (body?.pending ?? null) as { draft: CareerProfileDraft; report?: { warnings?: ParseWarning[]; review?: ImportReview } | null } | null)
      .catch(() => null)
    fetch('/api/profile', { cache: 'no-store' })
      .then((res) => {
        if (res.status === 200) return res.json()
        if (res.status === 404) return null
        throw new Error(String(res.status))
      })
      .then(async (data) => {
        const saved = data as CareerProfileFull | null
            savedSnapshotRef.current = saved ? fromFull(saved) : emptyEditor()
        // A PAID READING, KEPT FOR THEM (2026-09-11). Reopen the decision
        // exactly as if the CV had just been read: against a saved profile,
        // the keep-or-replace choice; with none, straight into the editor and
        // reviewed before creation. The original reading survives a refresh or a new device.
        const pending = await pendingRequest
        if (pending) {
          resolvesPendingRef.current = true
          setParseNotes(Array.isArray(pending.report?.warnings) ? pending.report.warnings : [])
          if (pending.report?.review?.version === 1) { reviewRequest.current++; setImportReview(pending.report.review) }
          if (hasSavedProfileContent(saved)) {
            setPendingDraft({ draft: recoverProjectDates(pending.draft), existing: saved as CareerProfileFull })
            setHasSavedProfile(true)
            savedVersionRef.current = versionOf(saved)
            setLoaded(true)
            return
          }
          setEditor(fromDraft(pending.draft))
          setReviewingImport(true)
          setLoaded(true)
          return
        }
        setEditor(saved ? fromFull(saved) : emptyEditor())
        if (!hasSavedProfileContent(saved) && window.location.pathname === '/profile/review' && new URLSearchParams(window.location.search).get('manual') === '1') setReviewingImport(true)
        setHasSavedProfile(hasSavedProfileContent(saved))
        // The version this editor was loaded from (audit H08): sent back on
        // save, so a stale tab cannot silently overwrite newer work.
        savedVersionRef.current = versionOf(saved)
        // Read-only employment gaps (TASK-067); absent on the draft/empty paths.
        const gaps = (data as { employment_gaps?: unknown } | null)?.employment_gaps
        setEmploymentGaps(Array.isArray(gaps) ? (gaps as EmploymentGap[]) : [])
        setEmploymentGapsStatus((data as {employment_gaps_status?:string}|null)?.employment_gaps_status === 'insufficient_precision' ? 'insufficient_precision' : 'known')
        setLoaded(true)
      })
      .catch(() => {
        // Non-fatal: fall back to an empty editor but surface a notice so the
        // founder/CTO can see pre-Supabase (no .env.local) behaviour distinctly.
        setEditor(emptyEditor())
        setLoadError('Could not load your saved profile. Reload this page before saving to protect your existing details.')
        setLoaded(true)
      })
  }, [])

  /**
   * Does a saved profile with content exist? (founder request 2026-09-11)
   *
   * When it does, the import panel collapses to "Recreate my profile" rather
   * than asking a user who already uploaded a CV to create their profile again.
   * Set by the load above and by the first explicitly confirmed save. Uses the same
   * test as the add-or-replace screen (hasSavedProfileContent), so the two can
   * never disagree about whether a profile exists. Declared after the load
   * effect that sets it — safe, because an effect runs after render.
   */
  const [hasSavedProfile, setHasSavedProfile] = useState(false)
  const manualRequested = manualEntry || searchParams.get('manual') === '1'
  const showIntake = !reviewingImport && !pendingDraft && (importProcessing || isImportRoute || Boolean(importParam) || (!hasSavedProfile && !manualRequested && !loadError))
  useEffect(() => {
    if (!loaded || !editor || !showIntake || isImportRoute) return
    window.history.replaceState(null, '', `/profile/import${initialImportMode === 'idle' ? '' : `?import=${initialImportMode}`}`)
  }, [loaded, editor, showIntake, isImportRoute, initialImportMode])
  const observeImportProcessing = useCallback((processing: boolean) => {
    setImportProcessing(processing)
    if (processing) window.scrollTo({ top: 0 })
    if (window.location.pathname === '/profile/import') {
      const params = new URLSearchParams(window.location.search)
      if (processing) params.set('stage', 'processing')
      else params.delete('stage')
      window.history.replaceState(null, '', `/profile/import${params.size ? `?${params}` : ''}`)
    }
  }, [])


  /**
   * This page has loaded the CV reading kept on the server (migration 047) and
   * is resolving it. The next successful save resolves it, so the server copy
   * is deleted then (see onSubmit); "Keep my profile as it is" deletes it
   * straight away. Declared after the effect that sets it — safe, an effect
   * runs after render.
   */
  const resolvesPendingRef = useRef(false)

  // Ingest a draft produced inline by the ResumeImport panel — the same decision
  // the mount effect makes for a sessionStorage handoff: against a profile that
  // already has content, go through the add-or-replace choice; otherwise load it
  // into the same editor without saving. Compared against the SAVED profile
  // (a fresh GET), never the possibly-unsaved editor, matching that contract.
  const ingestDraft = useCallback((draft: CareerProfileDraft, notes?: ParseWarning[], incomingReview?: ImportReview) => {
    setReviewEditing(false)
    setCheckedSections({})
    reviewPersistedRef.current = false
    originalReviewRef.current = null
    recoveryImportRef.current = null
    recoverySourceRef.current = null
    clearReviewRecovery(reviewStorage())
    setClaimedScan(null) // A new inline import has no associated scan score.
    setParseNotes(notes ?? [])
    if (incomingReview) { reviewRequest.current++; setImportReview(incomingReview) } else refreshImportReview()
    setSaveError(null)
    setLoadError(null)
    // The ?import= deep link has done its job once a reading arrives. Left in
    // the URL, the import panel reopened in paste mode after the user chose
    // Add or Replace — an empty box asking for another CV (seen live
    // 2026-09-12) instead of folding to "Your profile is already created".
    // Keep the input/processing screen mounted through the saved-profile lookup.
    return fetch('/api/profile', { cache: 'no-store' })
      .then((res) => { if (res.status === 404) return null; if (!res.ok) throw new Error('Profile lookup failed'); return res.json() })
      .then((data) => {
        const saved = data as CareerProfileFull | null
            savedSnapshotRef.current = saved ? fromFull(saved) : emptyEditor()
        if (!hasSavedProfileContent(saved)) {
          setEditor(fromDraft(draft))
          setReviewingImport(true)
          return
        }
        savedVersionRef.current = versionOf(saved)
        setHasSavedProfile(true)
        setPendingDraft({ draft: recoverProjectDates(draft), existing: saved as CareerProfileFull })
      })
      .catch(() => {
        // Could not confirm whether a saved profile exists. Do not assume none —
        // that assumption is what silently wipes data. Show the draft in the
        // editor (replace unavailable), never auto-save over unknown state.
        setEditor(fromDraft(draft))
        setReviewingImport(true)
        setLoadError('We could not check your existing profile. Reload before confirming to protect saved details.')
      })
  }, [refreshImportReview])

  // ---- Live readiness from the current editor state ------------------------
  const readiness: ReadinessResult = useMemo(() => {
    if (!editor) return { score: 0, category: 'fresher', missing: [] }
    return calculateReadiness({
      currently_in_gulf: editor.currently_in_gulf,
      career_stage:contextFromProfile(editor).careerStage,
      has_gulf_experience: contextFromProfile(editor).hasGulfExperience,
      no_formal_qualification: contextFromProfile(editor).noFormalQualification,
      professional_summary: editor.professional_summary,
      full_name: editor.full_name,
      phone: editor.phone,
      email: editor.email,
      current_location: editor.current_location,
      target_job_title: editor.target_job_title,
      target_country: editor.target_country || undefined,
      target_industry: editor.target_industry,
      target_company: editor.target_company,
      visa_status: editor.visa_status,
      visa_transferable: editor.visa_transferable,
      notice_period: editor.notice_period,
      passport_validity_date: editor.passport_validity_date,
      work_experience: editor.work_experience,
      education: editor.education,
      certifications: editor.certifications,
      skills: editor.skills,
    })
  }, [editor])

  // ---- Per-section point totals --------------------------------------------
  // `fieldPointsFor` gives what each scored field is worth for THIS user's
  // category; `readiness.missing` says which are still empty. Earned = total
  // minus whatever in that section is still outstanding, so the chips always
  // reconcile with the ring above them instead of being a second, drifting
  // source of truth.
  const sectionPoints = useMemo(() => {
    if (!editor) return {}
    const perField = fieldPointsFor(readiness.category, { ...editor, career_stage: contextFromProfile(editor).careerStage, currently_in_gulf: editor.currently_in_gulf ?? false })
    const missingFields = new Set(readiness.missing.map((m) => m.field))
    const out: Record<string, { earned: number; total: number }> = {}
    for (const [sectionId, fields] of Object.entries(SECTION_FIELDS)) {
      let total = 0
      let earned = 0
      for (const f of fields) {
        const pts = perField[f] ?? 0
        total += pts
        if (!missingFields.has(f)) earned += pts
      }
      out[sectionId] = { earned, total }
    }
    return out
  }, [readiness.category, readiness.missing, editor])

  const pointsFor = useCallback(
    (sectionId: string) => sectionPoints[sectionId] ?? { earned: 0, total: 0 },
    [sectionPoints]
  )

  // ---- Which step is open ---------------------------------------------------
  // Independent toggles rather than a strict one-at-a-time accordion: forcing a
  // section shut when another opens loses the user's place, and someone
  // cross-checking dates between two jobs has a legitimate reason to keep two
  // open at once.
  // Populated only after the user actually tries to save — a field is never
  // shown as an error before they have had a chance to fill it.
  const [invalidFields, setInvalidFields] = useState<Set<string>>(new Set())
  const [expandedWorkKey, setExpandedWorkKey] = useState<string | null>(null)
  /**
   * One open record per non-employment list (2026-12-01).
   *
   * Education, certifications and custom entries used to render EVERY field of
   * EVERY record at once — three qualifications meant twenty visible inputs. Each
   * list now opens one compact record at a time, the same interaction work
   * experience already used. One key per list, so opening a certificate does not
   * close the qualification being edited.
   */
  const [expandedRecordKey, setExpandedRecordKey] = useState<Record<string, string | null>>({})
  const toggleRecord = useCallback((list: string, key: string) => {
    setExpandedRecordKey((prev) => ({ ...prev, [list]: prev[list] === key ? null : key }))
  }, [])
  const didAutoOpen = useRef(false)

  // Existing profiles start on contact fields. An explicit section link wins,
  // and loading or editing fields never re-opens a section the user closed.
  useEffect(() => {
    if (didAutoOpen.current || !editor) return
    didAutoOpen.current = true
    const started = FORM_SECTIONS.some((s) => (sectionPoints[s.id]?.earned ?? 0) > 0)
    if (!started) return
    setOpenSections(previous => Object.keys(previous).length ? previous : { sec_identity: true })
  }, [editor, sectionPoints])

  const toggleSection = useCallback((sectionId: string) => {
    setOpenSections((prev) => ({ ...prev, [sectionId]: !prev[sectionId] }))
  }, [])

  // ---- "Improve your profile" (2026-09-11) ----------------------------------
  // Career Profile and Profile Strength are one page (founder decision). The
  // panel under the header carries both scores: Profile Strength is `readiness`
  // above, and Gulf Readiness is computed here.
  //
  // Same engine, field mapping and scenario reconstruction as the dashboard
  // card — but fed from the EDITOR, so it moves as the user types, like the
  // ring. Highlights split the way the save splits them, so a saved profile
  // scores the same here and on the dashboard. Deferred: it reads every text
  // field, and a keystroke should never wait on it.
  const deferredEditor = useDeferredValue(editor)
  const gulfReadiness = useMemo(() => {
    if (!deferredEditor) return null
    const d = deferredEditor
    return scoreProfileReadiness(
      {
        currently_in_gulf: d.currently_in_gulf,
        date_of_birth: d.date_of_birth,
        professional_summary: d.professional_summary,
        phone: d.phone,
        email: d.email,
        // These were missing here (found 2026-10-01) while the dashboard sent
        // them, so the two pages scored the same profile differently.
        nationality: d.nationality,
        visa_status: d.visa_status,
        notice_period: d.notice_period,
        current_location: d.current_location,
        additional_information: d.additional_information.map((a) => ({ label: a.label, value: a.value })),
        photo_url: d.photo_url,
        photo_visible: d.field_visibility.photo,
        photo_checklist_confirmed: d.photo_checklist_confirmed,
        passport_validity_date: d.passport_validity_date,
        passport_type: d.passport_type,
        visa_transferable: d.visa_transferable,
        whatsapp: d.whatsapp,
        has_driving_license: d.has_driving_license,
        driving_license_country: d.driving_license_country,
        arabic_level: (d.arabic_level || null) as ArabicLevel | null,
        degree_attestation: (d.degree_attestation || null) as PaperworkStatus | null,
        professional_licence: (d.professional_licence || null) as PaperworkStatus | null,
        saudi_verification: (d.saudi_verification || null) as PaperworkStatus | null,
        target_country: d.target_country || null,
        target_job_title: d.target_job_title,
        work_experience: deferredEditor.work_experience.map((w) => ({
          company: w.company,
          role: w.role,
          start_date: w.start_date,
          end_date: w.end_date || null,
          end_date_unconfirmed: w.end_date_unconfirmed,
          location: w.location,
          description: w.description,
          highlights: w.highlights.split('\n'),
        })),
        skills: deferredEditor.skills.map((s) => ({ name: s.name })),
        certifications: deferredEditor.certifications.map((c) => ({ name: c.name, issuer: c.issuer })),
        education: deferredEditor.education.map((e) => ({
          degree: e.degree,
          institution: e.institution,
          field_of_study: e.field_of_study,
        })),
      },
      answersFromReadinessCategory(readiness.category),
    )
  }, [deferredEditor, readiness.category])

  /**
   * WHICH PART OF THE PROFILE each Improve item belongs to (founder request
   * 2026-09-11). Named with the section's own label and identity colour — the
   * colour the section wears below — so an item and the place it is fixed read
   * as the same thing.
   */
  const sectionOfField = useCallback(
    (field: string) => field === 'photo_url' ? 'sec_identity' : Object.entries(SECTION_FIELDS).find(([, fields]) => fields.includes(field.split('.')[0]))?.[0],
    [],
  )
  const sectionTag = useCallback((sectionId: string | undefined) => {
    const s = FORM_SECTIONS.find((x) => x.id === sectionId)
    return s ? { id: s.id, label: s.label, chip: SECTION_ACCENT.chip } : null
  }, [])
  const improveMissing = useMemo(
    () => readiness.missing.map((m) => ({ ...m, section: sectionTag(sectionOfField(m.field)) })),
    [readiness.missing, sectionTag, sectionOfField],
  )
  // Gulf dimensions → the section a user edits to raise them. The situation
  // dimension (gulf_market_position) is never a recommendation, so it has none.
  // resume_quality ("quantify achievements and add a targeted summary") →
  // Professional summary.
  const gulfSectionFor = useCallback(
    (dimension: string, field?: string) => {
      // A step about one field belongs to that field's section (a driving
      // licence step is in Driving license, not Identity).
      const owner = field ? sectionOfField(field) : undefined
      if (owner) return sectionTag(owner)
      const map: Record<string, string> = {
        work_experience: 'sec_work_experience',
        skills: 'sec_skills',
        education: 'sec_education',
        certifications: 'sec_certifications',
        resume_quality: 'sec_summary',
        gulf_essentials: 'sec_identity',
      }
      return sectionTag(map[dimension])
    },
    [sectionTag, sectionOfField],
  )

  /**
   * An Improve item → open its section and, for a single field, focus it. List
   * fields (work experience, skills, …) have no single input, so those scroll
   * to their section.
   *
   * The focus runs in an EFFECT — after React has committed the opened
   * section — not in a requestAnimationFrame, which never fires in a tab that
   * is not being painted. Found 2026-09-11: the section opened, the cursor
   * never arrived.
   *
   * Every fix opens the canonical full editor. All other section headings
   * stay available; the focus effect waits for the requested section to open.
   */
  const [pendingFocus, setPendingFocus] = useState<{ field?: string; sectionId?: string; categoryBlock?: string } | null>(null)
  const goToProfilePart = useCallback(
    (target: { field?: string; sectionId?: string; categoryBlock?: string }) => {
      if (isReviewRoute) setReviewEditing(true)
      const sectionId = target.sectionId ?? (target.field ? sectionOfField(target.field) ?? (target.field.startsWith('work_experience') ? 'sec_work_experience' : target.field.startsWith('education') ? 'sec_education' : target.field.startsWith('skills') ? 'sec_skills' : target.field.startsWith('certifications') ? 'sec_certifications' : 'sec_additional') : undefined)
      const roleIndex = target.field?.match(/^work_experience\.(\d+)/)?.[1]
      if (roleIndex !== undefined && editor?.work_experience[Number(roleIndex)]) setExpandedWorkKey(editor.work_experience[Number(roleIndex)].key)
      const record = target.field?.match(/^(education|certifications|projects)\.(\d+)\./)
      if (record && editor) {
        const group = record[1] as 'education' | 'certifications' | 'projects'
        const row = editor[group]?.[Number(record[2])]
        if (row) setExpandedRecordKey(previous => ({ ...previous, [group]: row.key }))
      }
      if (sectionId) {
        setActiveReviewSection(sectionId)
        setOpenSections((prev) => ({ ...prev, [sectionId]: true }))
        if (target.field) setGuidedSections(previous => [...new Set([...previous, sectionId])])
      }
      setPendingFocus({ field: target.field, sectionId, categoryBlock: target.categoryBlock })
      if (inlineSection && view === 'summary' && sectionId) setInlineSection(sectionId)
      else showView('details')
    },
    [sectionOfField, showView, editor, isReviewRoute, inlineSection, view],
  )
  // ?open=sec_certifications (optimizer v3, 2026-10-02): the level screen's
  // "add a certificate you hold" link lands on the right section, open.
  const openedFromLink = useRef(false)
  useEffect(() => {
    const open = searchParams.get('open')
    if (openedFromLink.current || !loaded || !editor || !open || !FORM_SECTIONS.some((s) => s.id === open)) return
    openedFromLink.current = true
    goToProfilePart({ sectionId: open })
  }, [loaded, editor, searchParams, goToProfilePart])

  useEffect(() => {
    if (!pendingFocus) return
    // Wait until the screen holding the field is the one showing.
    if (view !== 'details' && !(view === 'summary' && inlineSection)) return
    if (pendingFocus.categoryBlock) {
      focusProfileBlockCategory(pendingFocus.categoryBlock)
      setPendingFocus(null)
      return
    }
    const byId = (id: string) => document.getElementById(id)
    // PhoneField ids its number input `f_<key>_number` (its dial code is `_dial`).
    const nested = pendingFocus.field?.match(/^(work_experience|education|skills|certifications|projects)\.(\d+)\.(.+)$/)
    const row = nested && editor ? editor[nested[1] as 'work_experience' | 'education' | 'skills' | 'certifications' | 'projects']?.[Number(nested[2])] : null
    const nestedField = nested?.[3] === 'date_order' ? (nested[1] === 'education' ? 'end_year' : 'end_date') : nested?.[3] === 'current_status' ? 'end_date' : nested?.[3]?.startsWith('highlights') ? 'highlights' : nested?.[3]
    const nestedId = row && nested ? `f_${nested[1]}_${row.key}_${nestedField}` : null
    const legacyWorkId = row && nested?.[1] === 'work_experience' ? `f_work_${nestedField === 'start_date' ? 'start' : nestedField === 'end_date' ? 'end' : nestedField}_${row.key}` : null
    const legacyCertId = row && nested?.[1] === 'certifications' && ['issue_date', 'expiry_date'].includes(nestedField ?? '') ? `f_cert_${nestedField === 'issue_date' ? 'issue' : 'expiry'}_${row.key}` : null
    const input = pendingFocus.field ? (byId(`f_${pendingFocus.field}`) ?? byId(`f_${pendingFocus.field}_number`) ?? (nestedId ? byId(nestedId) : null) ?? (legacyWorkId ? byId(legacyWorkId) : null) ?? (legacyCertId ? byId(legacyCertId) : null)) : null
    const target = input ?? (pendingFocus.sectionId ? byId(pendingFocus.sectionId) : null)
    setPendingFocus(null)
    if (!target) return
    // Personal/Gulf facts can live inside a collapsed disclosure. Reveal ancestors
    // before focusing a validation or readiness target.
    let disclosure = target.closest('details')
    while (disclosure) { disclosure.open = true; disclosure = disclosure.parentElement?.closest('details') ?? null }
    target.scrollIntoView({ behavior: inlineSection ? 'instant' : window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: inlineSection ? (input ? 'center' : 'nearest') : input ? 'center' : 'start' })
    const focusTarget = input ?? (inlineSection ? target : target.querySelector<HTMLElement>('h2 button[aria-expanded]'))
    focusTarget?.focus({ preventScroll: true })
  }, [pendingFocus, view, editor, inlineSection])

  // ---- Section status (2026-09-23) -------------------------------------------
  // Complete / Needs attention / Missing / Optional, from what is actually in
  // each section — not only whether a scored field exists. "Needs attention"
  // names the specific gap (a role without dates, a role with no activities,
  // a summary too short to write from), because those are what weaken every
  // CV built from this profile.
  const sectionStatuses: SectionSummary[] = useMemo(() => {
    if (!editor) return []
    const e = editor
    const filled = (v: string | null | undefined) => (v ?? '').trim() !== ''
    const status = (id: string): { status: SectionStatus; hint: string } => {
      switch (id) {
        case 'sec_status':
          return filled(e.target_job_title)
            ? { status: 'complete', hint: 'Your target role is set.' }
            : { status: 'attention', hint: 'Add the job title you are aiming for.' }
        case 'sec_identity': {
          if (!filled(e.full_name) || !validProfilePhone(e.phone) || !validProfileEmail(e.email))
            return { status: 'missing', hint: 'Add your name, phone and email.' }
          if (!filled(e.current_location) || !filled(e.visa_status) || !filled(e.notice_period))
            return { status: 'attention', hint: 'Add your location, visa status and notice period — Gulf recruiters ask first.' }
          return { status: 'complete', hint: 'Contact and availability are complete.' }
        }
        case 'sec_license':
          return e.has_driving_license !== null
            ? { status: 'complete', hint: 'Driving licence answered.' }
            : { status: 'optional', hint: 'Add a driving licence if you hold one.' }
        case 'sec_summary': {
          const words = e.professional_summary.trim().split(/\s+/).filter(Boolean).length
          if (words === 0) return { status: 'missing', hint: 'Add a short summary of who you are professionally.' }
          if (words < 25) return { status: 'attention', hint: 'Your summary is very short — 3 or 4 sentences works best.' }
          return { status: 'complete', hint: 'Summary added.' }
        }
        case 'sec_work_experience': {
          const roles = e.work_experience.filter((w) => filled(w.role) || filled(w.company))
          if (roles.length === 0) return { status: 'missing', hint: 'Add your jobs, newest first.' }
          if (roles.some((w) => !filled(w.role) || !filled(w.company) || !filled(w.start_date)))
            return { status: 'attention', hint: 'A job is missing its title, company or start date.' }
          if (roles.some(w => !w.end_date && w.end_date_unconfirmed))
            return { status: 'attention', hint: 'Confirm whether your role is current or add its end date.' }
          if (roles.some((w) => !filled(w.description) && !filled(w.highlights)))
            return { status: 'attention', hint: 'Add what you did in each job — resumes are written from these lines.' }
          return { status: 'complete', hint: `${roles.length} job${roles.length === 1 ? '' : 's'} with dates and activities.` }
        }
        case 'sec_education': {
          const rows = e.education.filter((x) => filled(x.degree) || filled(x.institution))
          if (rows.length === 0) return { status: 'missing', hint: 'Add your highest degree or diploma.' }
          if (rows.some((x) => !filled(x.degree) || !filled(x.institution)))
            return { status: 'attention', hint: 'An education entry is missing its degree or institution.' }
          return { status: 'complete', hint: 'Education added.' }
        }
        case 'sec_skills': {
          const n = e.skills.filter((x) => filled(x.name)).length
          if (n === 0) return { status: 'missing', hint: 'Add the tools, systems and skills you use.' }
          if (n < 5) return { status: 'attention', hint: 'Add a few more specific skills and tools.' }
          return { status: 'complete', hint: `${n} skills listed.` }
        }
        case 'sec_certifications': {
          const n = e.certifications.filter((x) => filled(x.name)).length
          if (n > 0) return { status: 'complete', hint: `${n} certification${n === 1 ? '' : 's'} listed.` }
          return (sectionPoints[id]?.total ?? 0) > 0
            ? { status: 'missing', hint: 'Add certifications you hold — Gulf employers often ask for them by name.' }
            : { status: 'optional', hint: 'Add certifications if you hold any.' }
        }
        case 'sec_projects':
          return e.projects?.length ? { status: e.projects.some(row => !row.name.trim()) ? 'attention' : 'complete', hint: 'Named projects and your contributions.' } : { status: 'optional', hint: 'Add a named project when applicable.' }
        case 'sec_additional':
          return e.additional_information.some((x) => filled(x.value))
            ? { status: 'complete', hint: 'Additional information added.' }
            : { status: 'optional', hint: 'Languages, availability or anything else worth knowing.' }
        default:
          return { status: 'optional', hint: '' }
      }
    }
    return FORM_SECTIONS.map((s) => ({ id: s.id, label: s.label, ...status(s.id) }))
  }, [editor, sectionPoints])

  const statusOf = useCallback(
    (sectionId: string) => sectionStatuses.find((s) => s.id === sectionId)?.status,
    [sectionStatuses],
  )

  // ---- Is everything saved? (2026-09-23) -------------------------------------
  // The body a save would send, compared with the body last saved or loaded.
  const [savedBaseline, setSavedBaseline] = useState<string | null>(null)
  const currentBody = useMemo(() => (editor ? JSON.stringify(buildPutBody(editor)) : null), [editor])
  useEffect(() => {
    // A brand-new user's blank form is the baseline too (2026-09-25): it used
    // to have none, so an untouched empty profile said "You have unsaved
    // changes" before anything was typed.
    // Only a genuinely EMPTY form — an unsaved CV reading must still read as unsaved.
    const blankForm = !hasSavedProfile && currentBody === JSON.stringify(buildPutBody(emptyEditor()))
    if (savedBaseline === null && loaded && (hasSavedProfile || blankForm) && !pendingDraft && !reviewingImport && currentBody) {
      setSavedBaseline(currentBody)
      savedSnapshotRef.current = editor
    }
  }, [savedBaseline, loaded, hasSavedProfile, pendingDraft, reviewingImport, currentBody, editor])
  const isDirty = photoChange !== undefined || reviewingImport || (currentBody !== null && currentBody !== savedBaseline)

  // Bind acknowledgement to the facts/decisions actually visible when checked.
  // A later passive render cannot erase a newer confirmation or certify changed facts.
  const reviewSignature = JSON.stringify([currentBody, mergeMode, mergeChoices, ambiguousChoices])
  const importConfirmed = acknowledgedReview === reviewSignature
  const setImportConfirmed = useCallback((confirmed: boolean) => setAcknowledgedReview(confirmed ? reviewSignature : null), [reviewSignature])
  const activeReview: ImportReview = importReview ?? { version: 1, id: 'pending-import', createdAt: '', sourceText: '', imported: { roles: 0, skills: 0, qualifications: 0, certificates: 0 }, wordingStatus: 'not_needed', changes: parseNotes.map((note, i) => ({ id: `note-${i}`, field: note.field, label: 'Please verify', kind: 'check', before: '', after: '', reason: note.message })) }
  const rawReviewChecks = editor ? resumeReviewChecks({ ...activeReview, currentRoles: [...(activeReview.currentRoles ?? []), ...editor.work_experience.filter(job => !job.end_date && !job.end_date_unconfirmed).map(currentRoleFingerprint)] }, editor, change => currentImportValue(editor, change)) : []
  const [fieldConfirmations, setFieldConfirmations] = useState<Record<string, string>>({})
  const confirmationScope = `${activeReview.id}:${savedVersionRef.current ?? 'new'}`
  const checkSignature = JSON.stringify(rawReviewChecks.filter(check => check.confirmable).map(check => [check.id, check.value, check.reason]))
  const confirmationScopeRef = useRef(confirmationScope)
  useEffect(() => {
    let cancelled = false
    const sameScope = confirmationScopeRef.current === confirmationScope
    confirmationScopeRef.current = confirmationScope
    const signatures = JSON.parse(checkSignature) as string[][]
    setFieldConfirmations(previous => sameScope ? Object.fromEntries(signatures.filter(([id, value, reason]) => previous[id] === JSON.stringify([value, reason])).map(([id]) => [id, previous[id]])) : {})
    if (!importReview?.id) return
    void (async () => {
      try {
        const stored = JSON.parse(sessionStorage.getItem(`${REVIEW_RECOVERY_KEY}:fields`) ?? 'null')
        if (stored?.scope !== confirmationScope || !stored.values || typeof stored.values !== 'object') return
        const restored: Record<string, string> = {}
        for (const check of JSON.parse(checkSignature) as string[][]) {
          const [id, value, reason] = check
          if (stored.values[id] === await confirmationDigest(confirmationScope, id, JSON.stringify([value, reason]))) restored[id] = JSON.stringify([value, reason])
        }
        if (!cancelled) setFieldConfirmations(previous => ({ ...previous, ...restored }))
      } catch { /* A fresh explicit review remains available without storage. */ }
    })()
    return () => { cancelled = true }
  }, [confirmationScope, checkSignature, importReview?.id])
  const reviewChecks = rawReviewChecks.map(check => check.confirmable && fieldConfirmations[check.id] === JSON.stringify([check.value, check.reason]) ? { ...check, status: 'passed' as const, reason: 'You explicitly verified this captured value against your source.' } : check)
  const verifyReviewField = async (id: string) => {
    const check = rawReviewChecks.find(item => item.id === id && item.confirmable && item.value.trim())
    if (!check || submitting) return
    const currentRole = check.field.match(/^work_experience\.(\d+)\.current_status$/)
    if (currentRole) {
      setEditor(previous => previous && ({ ...previous, work_experience: previous.work_experience.map((job, index) => index === Number(currentRole[1]) ? { ...job, end_date_unconfirmed: false } : job) }))
      return
    }
    const value = JSON.stringify([check.value, check.reason])
    setFieldConfirmations(previous => ({ ...previous, [id]: value }))
    setAcknowledgedReview(null)
    if (importReview?.id) {
      try {
        const digest = await confirmationDigest(confirmationScope, id, value)
        const stored = JSON.parse(sessionStorage.getItem(`${REVIEW_RECOVERY_KEY}:fields`) ?? 'null')
        const values = stored?.scope === confirmationScope && stored.values && typeof stored.values === 'object' ? stored.values : {}
        sessionStorage.setItem(`${REVIEW_RECOVERY_KEY}:fields`, JSON.stringify({ scope: confirmationScope, values: { ...values, [id]: digest } }))
      } catch { /* The current tab still retains the explicit decision. */ }
    }
  }
  const reviewPlan = importReviewPlan(reviewChecks, {})
  const [guidedSections, setGuidedSections] = useState<string[]>([])
  useEffect(() => {
    if (!editor || !invalidFields.size) return
    if (requiredMissing(editor).every(item => !invalidFields.has(String(item.key)))) {
      setInvalidFields(new Set())
      setSaveError(null)
    }
  }, [editor, invalidFields])

  const issueSection = (field: string) => ['date_of_birth', 'linkedin_url', 'passport_type'].includes(field) ? 'sec_identity' : sectionOfField(field) ?? sectionOfField(field.split('.')[0]) ?? 'sec_additional'
  const orderedIssues = [...reviewPlan.outstanding].sort((a, b) => {
    const sectionDifference = FORM_SECTIONS.findIndex(s => s.id === issueSection(a.field)) - FORM_SECTIONS.findIndex(s => s.id === issueSection(b.field))
    if (sectionDifference) return sectionDifference
    const fields = SECTION_FIELDS[issueSection(a.field)] ?? []
    return fields.indexOf(a.field.split('.')[0]) - fields.indexOf(b.field.split('.')[0]) || a.field.localeCompare(b.field, undefined, { numeric: true })
  })
  useEffect(() => { if (!orderedIssues.length) setShowImportIssues(false) }, [orderedIssues.length])
  const guidedState = (id: string): 'attention' | 'resolved' | undefined => !guidedSections.includes(id) && !(id === 'sec_identity' && editor?.linkedin_url.trim() && !validProfileLinkedIn(editor.linkedin_url)) ? undefined : orderedIssues.some(check => issueSection(check.field) === id) ? 'attention' : 'resolved'
  const guidedMessage = (id: string) => { const issue = orderedIssues.find(check => issueSection(check.field) === id); return issue ? `${issue.title}: ${issue.reason}` : undefined }
  const goToReviewField = (field: string) => {
    const sectionId = issueSection(field)
    setGuidedSections(previous => [...new Set([...previous, sectionId])])
    goToProfilePart({ field, sectionId })
  }
  const guideToFirstIssue = () => {
    const first = orderedIssues[0]
    if (!first) return
    setGuidedSections(previous => [...new Set([...previous, ...orderedIssues.map(check => issueSection(check.field))])])
    goToProfilePart({ field: first.field, sectionId: issueSection(first.field) })
  }

  useEffect(() => {
    // Guided Save focuses the actual field; the summary must not steal focus.
    if (showImportIssues && !guidedSections.length) { importIssueRef.current?.focus(); importIssueRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }) }
  }, [showImportIssues, guidedSections.length])

  const shownView = useRef(view)
  useEffect(() => {
    if (shownView.current === view) return
    if (shownView.current === 'details' && view !== 'details' && isDirty) {
      if (submitting || !window.confirm('Discard your unsaved Career Profile changes?')) { showView('details'); return }
      setEditor(savedSnapshotRef.current ?? emptyEditor())
      setPhotoChange(undefined)
      setSaveError(null)
    }
    shownView.current = view
    if (!pendingFocus) window.scrollTo({ top: 0 })
  }, [view, pendingFocus, isDirty, submitting, showView])

  /** Everything a CardSection needs, so each call site stays one line of props. */
  const sectionProps = useCallback(
    (sectionId: string) => {
      const idx = FORM_SECTIONS.findIndex((s) => s.id === sectionId)
      const fields = sectionId === 'sec_identity'
        ? [...SECTION_FIELDS.sec_identity, 'date_of_birth', 'passport_type', 'linkedin_url', 'photo_url']
        : sectionId === 'sec_summary' ? ['professional_summary'] : SECTION_FIELDS[sectionId] ?? []
      const signature = JSON.stringify([fields.map(key => editor?.[key as keyof EditorData]), sectionId === 'sec_summary' ? profileHeadline(editor?.additional_information ?? [])?.value : null])
      return {
        id: sectionId,
        inline: view === 'summary' && inlineSection === sectionId,
        step: idx + 1,
        ...(reviewingImport ? {} : pointsFor(sectionId)),
        open: Boolean(openSections[sectionId]),
        onToggle: () => toggleSection(sectionId),
        accent: SECTION_ACCENT,
        status: reviewingImport ? undefined : statusOf(sectionId),
        sourceState: reviewingImport && checkedSections[sectionId] === signature ? 'Confirmed' : undefined,
        onConfirmSection: reviewingImport ? () => setCheckedSections(previous => ({ ...previous, [sectionId]: signature })) : undefined,
      }
    },
    [pointsFor, openSections, toggleSection, statusOf, reviewingImport, editor, checkedSections, inlineSection, view]
  )

  // The nine sections as blocks for the completeness screen.
  const sectionBlocks: SectionBlock[] = useMemo(
    () =>
      sectionStatuses.map((s, i) => ({
        ...s,
        step: i + 1,
        ...(sectionPoints[s.id] ?? { earned: 0, total: 0 }),
        accent: SECTION_ACCENT,
      })),
    [sectionStatuses, sectionPoints],
  )

  // ---- Profile settings: which details the profile actually holds ----------
  // A toggle for an empty detail changes nothing on the CV, and says so.
  const visibilityFilled = useMemo((): Record<keyof FieldVisibility, boolean> | null => {
    if (!editor) return null
    const has = (v: string) => v.trim() !== ''
    return {
      photo: has(editor.photo_url),
      full_name: has(editor.full_name),
      nationality: has(editor.nationality),
      date_of_birth: has(editor.date_of_birth),
      passport_type: has(editor.passport_type),
      passport_validity: has(editor.passport_validity_date),
      visa_status: has(editor.visa_status),
      visa_transferable: editor.visa_transferable !== null,
      notice_period: has(editor.notice_period),
      current_location: has(editor.current_location),
      phone: has(editor.phone),
      whatsapp: has(editor.whatsapp),
      email: has(editor.email),
      linkedin_url: has(editor.linkedin_url),
      additional_information: editor.additional_information.some((a) => has(a.value)),
    }
  }, [editor])
  const setVisibility = useCallback((key: keyof FieldVisibility, shown: boolean) => {
    setEditor((e) => (e ? { ...e, field_visibility: { ...e.field_visibility, [key]: shown } } : e))
  }, [])


  // ---- Phone / WhatsApp: split for editing, joined for storage --------------
  // The DB columns stay single strings (lib/phone.ts explains why), so the
  // number is derived from storage. The selected dial code also has draft state
  // so choosing a code before entering a number survives an empty stored value.
  const [phoneDraftDial, setPhoneDraftDial] = useState('')
  const [whatsappDraftDial, setWhatsappDraftDial] = useState('')
  const [editWhatsapp,setEditWhatsapp]=useState(false)
  // A local visual acknowledgement only; an empty saved number is not a declaration.
  const [whatsappCleared, setWhatsappCleared] = useState(false)
  const storedPhoneParts = useMemo(() => splitPhone(editor?.phone), [editor?.phone])
  const storedWhatsappParts = useMemo(() => splitPhone(editor?.whatsapp), [editor?.whatsapp])
  const phoneParts = { ...storedPhoneParts, dial: storedPhoneParts.dial || (!storedPhoneParts.number ? phoneDraftDial : '') }
  const whatsappParts = { ...storedWhatsappParts, dial: storedWhatsappParts.dial || (!storedWhatsappParts.number ? whatsappDraftDial : '') }

  const categoryCopy = CATEGORY_COPY[readiness.category]
  const itemsLeft = readiness.missing.length

  // "Finish these to reach 100" → scroll/focus the inline field (never a route).
  const setField = useCallback((patch: Partial<EditorData>) => {
    setEditor((e) => (e ? { ...e, ...patch } : e))
    setSaveError(null)
  }, [])

  // ---- Row adders -----------------------------------------------------------
  // Named rather than inline so the same handler backs both the header button
  // and the "Add another" button under each list. Senior candidates routinely
  // have five or more roles and several qualifications, so adding the next one
  // has to be obvious from where the user actually is — the bottom of the list
  // they just finished — not only from a control in the section header.
  const addWork = useCallback(() => {
    const key = uid()
    setExpandedWorkKey(key)
    setOpenSections(prev => ({ ...prev, sec_work_experience: true }))
    setPendingFocus({ sectionId: 'sec_work_experience', field: `work_role_${key}` })
    setEditor((e) =>
      e
        ? {
            ...e,
            work_experience: [
              ...e.work_experience,
              { key, company: '', role: '', start_date: '', end_date: '', end_date_unconfirmed: true, location: '', description: '', highlights: '', gcc_country: '' },
            ],
          }
        : e
    )
  }, [])

  const addEducation = useCallback(() => {
    setEditor((e) =>
      e
        ? {
            ...e,
            education: [
              ...e.education,
              { key: uid(), degree: '', institution: '', field_of_study: '', start_year: '', end_year: '' },
            ],
          }
        : e
    )
  }, [])

  const addSkill = useCallback(() => {
    setEditor((e) => (e ? { ...e, skills: [...e.skills, { key: uid(), name: '' }] } : e))
  }, [])

  const addCertification = useCallback(() => {
    setEditor((e) =>
      e
        ? {
            ...e,
            certifications: [
              ...e.certifications,
              { key: uid(), name: '', issuer: '', issue_date: '', expiry_date: '' },
            ],
          }
        : e
    )
  }, [])



  // Phone/WhatsApp write back as one joined string — see the phoneParts note above.
  const setPhone = useCallback(
    (dial: string, number: string) => setEditor(current => {
      if (!current) return current
      const phone = joinPhone(dial, number)
      const sameNumber = Boolean(current.phone.replace(/\D/g, '')) && current.whatsapp.replace(/\D/g, '') === current.phone.replace(/\D/g, '')
      return { ...current, phone, whatsapp: sameNumber ? phone : current.whatsapp }
    }),
    []
  )
  const setWhatsapp = useCallback(
    (dial: string, number: string) => setField({ whatsapp: joinPhone(dial, number) }),
    [setField]
  )

  const updateList = useCallback(
    <T extends { key: string }>(list: T[], key: string, patch: Partial<T>): T[] =>
      list.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    []
  )

  const onSubmit = useCallback(
    async (destination: 'stay' | 'review', reviewedEditor?: EditorData) => {
      if (!editor || submitting || importProcessing || loadError || (reviewingImport && destination !== 'review')) return
      const saveEditor = reviewedEditor ?? editor
      if (reviewedEditor) setEditor(reviewedEditor)
      setSaveError(null)

      const badDate = invalidEditorDates(saveEditor)[0]
      if (badDate) { setSaveError('Correct the invalid date before saving. Use only the date information you know.'); goToProfilePart({sectionId: badDate.sectionId, field: badDate.field}); return }
      const blankProject = (saveEditor.projects ?? []).findIndex(project => !project.name.trim())
      if (blankProject !== -1) { setSaveError('Name the project or remove the empty entry.'); goToProfilePart({ field: `projects.${blankProject}.name` }); return }
      const missing = requiredMissing(saveEditor)
      if (missing.length > 0) {
        // Mark the fields, open the sections holding them, and scroll to the
        // first one. Naming them in a sentence is not enough on a nine-section
        // form — the user still has to hunt.
        setInvalidFields(new Set(missing.map((m) => String(m.key))))
        setSaveError(
          missing.length === 1
            ? `${missing[0].label} is required.`
            : `${missing.length} required fields are still empty: ${missing.map((m) => m.label).join(', ')}.`
        )
        const owning = new Set<string>()
        for (const m of missing) {
          for (const [sectionId, fields] of Object.entries(SECTION_FIELDS)) {
            if ((fields as readonly string[]).includes(String(m.key))) owning.add(sectionId)
          }
        }
        // target_industry/target_job_title live in Status & target; contact
        // fields in Identity. Fall back to opening both if a key is unmapped.
        if (owning.size === 0) { owning.add('sec_status'); owning.add('sec_identity') }
        setGuidedSections(previous => [...new Set([...previous, ...owning])])
        setOpenSections((prev) => {
          const next = { ...prev }
          owning.forEach((id) => { next[id] = true })
          return next
        })
        // The fields are on the full-profile screen; a save from the overview
        // or the settings screen goes there first. The focus effect handles
        // PhoneField's `_number` id — a missing phone once scrolled to nothing
        // (seen live 2026-09-12 on "Replace" with a CV that has no phone).
        const firstSection = sectionOfField(String(missing[0].key)) ?? [...owning][0]
        if (isReviewRoute) setReviewEditing(true)
        setPendingFocus({ field: String(missing[0].key), sectionId: firstSection })
        if (destination !== 'review') {
          if (inlineSection && firstSection) setInlineSection(firstSection)
          else showView('details')
        }
        return
      }
      setInvalidFields(new Set())

      setSubmitting(true)
      let profileWritten = false
      try {
        const res = await fetch('/api/profile', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...buildPutBody(saveEditor), expected_updated_at: savedVersionRef.current, confirmed_for_referral: destination === 'review' }),
        })
        if (!res.ok) {
          let msg = 'Saving failed. Please try again.'
          try {
            const body = await res.json()
            if (body?.error) {
              msg = String(body.error)
              const invalid = /^Invalid field: ([\w.\[\]]+)/.exec(msg)?.[1]?.replace(/\[(\d+)\]/g, '.$1')
              if (invalid) goToProfilePart({ field: invalid })
            }
          } catch {
            /* keep default */
          }
          setSaveError(msg)
          setSubmitting(false)
          return
        }
        profileWritten = true
        // Reloading saved IDs can render before pending cleanup finishes.
        // Do not recreate an unsaved checkpoint for an already committed profile.
        reviewPersistedRef.current = true
        // Persist only after an explicit Save or review confirmation.
        // The next save is checked against the version just written.
        const savedBody = (await res.json().catch(() => null)) as { updated_at?: string | null } | null
        if (savedBody?.updated_at) savedVersionRef.current = savedBody.updated_at
        savedSnapshotRef.current = saveEditor
        setSavedBaseline(JSON.stringify(buildPutBody(saveEditor)))
        setHasSavedProfile(true)
        let photoError: string | null = null
        if (photoChange !== undefined) {
          try {
            const body = photoChange ? new FormData() : undefined
            if (body && photoChange) body.set('photo', photoChange)
            const response = await fetch('/api/profile/photo', { method: photoChange ? 'POST' : 'DELETE', body })
            const result = await response.json().catch(() => null)
            if (!response.ok) photoError = result?.error ?? 'Please try the photo again.'
            else setPhotoChange(undefined)
          } catch { photoError = 'Check your connection and try the photo again.' }
        }
        // Reload server IDs and the optimistic version after all writes. This is
        // especially important because the existing photo endpoint changes updated_at.
        const refreshed = await fetch('/api/profile', { cache: 'no-store' })
        if (!refreshed.ok) {
          setLoadError('Your details were saved, but we could not reload the latest profile. Reload this page before making more changes.')
          setSaveError('Details saved. Reload to confirm the latest profile and photo.')
          setSubmitting(false)
          return
        }
        const latest = await refreshed.json() as CareerProfileFull
        const savedEditor = fromFull(latest)
        savedSnapshotRef.current = savedEditor
        savedVersionRef.current = versionOf(latest)
        setEditor(savedEditor)
        setSavedBaseline(JSON.stringify(buildPutBody(savedEditor)))
        if (photoError) {
          setSaveError(`Your profile details were saved, but your photo was not changed. ${photoError}`)
          setSubmitting(false)
          return
        }
        // …and if this save carried a CV reading kept on the server (migration
        // 047), that reading is now resolved: clear the copy so it is not
        // offered again. Awaited, so it is gone before any navigation. If the
        // delete fails the reading is simply offered once more — never lost.
        if (resolvesPendingRef.current) {
          resolvesPendingRef.current = false
          const cleanup = await fetch('/api/profile/pending-draft', { method: 'DELETE' }).catch(() => null)
          if (!cleanup?.ok) { resolvesPendingRef.current = true; setSaveError('Career Profile saved. The old resume reading could not be cleared; it may appear again.'); setSubmitting(false); return }
        }
        if (destination === 'review') {
          clearReviewRecovery(reviewStorage())
          try { sessionStorage.removeItem(INTAKE_KEY); sessionStorage.removeItem('gulf_readiness_answers') } catch { /* Storage may be unavailable. */ }
          // Keep the review locked until Home replaces this route.
          router.replace('/dashboard?profile=saved')
          return
        }
        if (destination === 'stay') {
          setSubmitting(false)
          if (inlineSection) {
            setInlineSaved(inlineSection)
            dismissInline(inlineSection)
          } else {
            showView('summary')
            window.scrollTo({ top: 0 })
          }
          return
        }

      } catch {
        setSaveError(profileWritten ? 'Your profile details were saved, but the latest profile could not be loaded. Reload before editing again.' : 'Network error. Please check your connection and try again.')
        if (profileWritten) setLoadError('Reload this page to confirm your saved profile and photo before making more changes.')
        setSubmitting(false)
      }
    },
    [editor, showView, submitting, importProcessing, reviewingImport, sectionOfField, photoChange, loadError, isReviewRoute, goToProfilePart, router, inlineSection, dismissInline]
  )

  useEffect(() => {
    if (!isDirty && !importProcessing) return
    const protectReview = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', protectReview)
    return () => window.removeEventListener('beforeunload', protectReview)
  }, [isDirty, submitting, importProcessing])

  // Next client-side navigation does not fire beforeunload. Guard app links too.
  useEffect(() => {
    if ((view !== 'details' && !inlineSection) || (!isDirty && !submitting && !importProcessing)) return
    const protectLink = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null
      if (!(link instanceof HTMLAnchorElement) || link.target === '_blank' || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      const next = new URL(link.href, window.location.href)
      if (inlineSection ? (next.pathname === window.location.pathname && next.search === window.location.search && Boolean(next.hash)) : next.pathname === '/profile' && viewFromParams(next.searchParams) === 'details') return
      if (submitting || importProcessing || !window.confirm('Leave without saving your Career Profile changes?')) {
        event.preventDefault(); event.stopImmediatePropagation()
      }
    }
    document.addEventListener('click', protectLink, true)
    return () => document.removeEventListener('click', protectLink, true)
  }, [view, isDirty, submitting, importProcessing, inlineSection])

  // An extraction is a pending draft, never a Career Profile. Only the
  // explicit review confirmation below calls the existing profile save API.
  useEffect(() => {
    if (pendingDraft || (reviewingImport && !manualEntry)) resolvesPendingRef.current = true
  }, [pendingDraft, reviewingImport, manualEntry])

  // "Keep my profile as it is": the reading is discarded on the user's word,
  // and nothing in the saved profile changes.
  const keepCurrentProfile = useCallback(async () => {
    if (!pendingDraft || submitting) return
    setSubmitting(true)
    setSaveError(null)
    try {
      // A new profile mount restores persisted readings. Finish deletion before
      // navigating, and preserve the local decision/recovery state on failure.
      for (const endpoint of ['/api/profile/pending-draft', '/api/profile/import-review']) {
        const response = await fetch(endpoint, { method: 'DELETE' })
        if (!response.ok) throw new Error('Reading cleanup failed')
      }
      clearReviewRecovery(reviewStorage())
      setEditor(fromFull(pendingDraft.existing))
      setPhotoChange(undefined)
      reviewRequest.current++
      setImportReview(null)
      setPendingDraft(null)
      resolvesPendingRef.current = false
      setReviewingImport(false)
      setAcknowledgedReview(null)
      router.replace('/profile')
    } catch {
      setSaveError('We could not discard this resume reading. Your saved profile is unchanged. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }, [pendingDraft, router, submitting])

  // Do not flash the ordinary editor while its existing draft moves to review.
  if (!isReviewRoute && (reviewingImport || pendingDraft)) return <main className={MAIN_CLASS}><PageSkeleton label="Opening Resume Review" /></main>

  // The upload decision comes BEFORE the editor exists, so nothing can be
  // saved — accidentally or otherwise — until the user has chosen.
  if (pendingDraft) {
    const merged = mergeDraftIntoProfile(pendingDraft.existing, pendingDraft.draft)
    const mergedEditor = {...fromFull(merged.profile), work_experience: fromFull(merged.profile).work_experience.map(job => job.id ? job : {...job,end_date_unconfirmed:!job.end_date && !activeReview.currentRoles?.includes(currentRoleFingerprint(job))})}
    const resumeReview = importReview?.id ? readReviewRecovery(reviewStorage(),importReview.id,versionOf(pendingDraft.existing),reviewSource(buildPutBody(mergedEditor)),isReviewEditor) : null

    const losses = describeReplaceLosses(pendingDraft.existing, pendingDraft.draft)
    const addedTotal = Object.values(merged.added).reduce((n, c) => n + c, 0)
    const lostEntries = Object.values(losses.entries).reduce((n, c) => n + c, 0)
    // Required contact fields this CV does not have. The losses warning lists
    // only fields a CV never states, so a CV with no phone cleared the phone in
    // silence and the save then stopped on "Phone number is required" (seen
    // live 2026-09-12). Said up front instead. Display only.
    const replaceMissing = requiredMissing(fromDraft(pendingDraft.draft)).map((m) => m.label.toLowerCase())

    return (
      <main className="ui-page-form page-gutter mx-auto flex min-h-dvh w-full flex-col justify-center bg-canvas py-10">
        <h1 className="type-title text-ink">
          Review your resume update
        </h1>
        <p className="mt-3 type-label leading-relaxed text-ink-soft">
          Compare your resume with your saved Career Profile. You can review new details, choose which saved values to replace, or skip this update.
        </p>

        {resumeReview ? <section className="mt-5 rounded-lg border border-line bg-white p-4"><h2 className="type-section">Resume unsaved review</h2><p className="type-helper">Continue the corrections kept in this tab. You will confirm again before saving.</p><Button onClick={()=>{setMergeOrigin(pendingDraft);originalReviewRef.current=resumeReview.original;setSavedBaseline(JSON.stringify(buildPutBody(fromFull(pendingDraft.existing))));setEditor(resumeReview.editor);if(resumeReview.presentation){setMergeMode(resumeReview.presentation.importMode==='updates'?'updates':'add');setMergeChoices(resumeReview.presentation.selectedUpdateIds);setAmbiguousChoices(resumeReview.presentation.ambiguousWorkChoices);if(resumeReview.presentation.openSectionId)setOpenSections({[resumeReview.presentation.openSectionId]:true})}setPendingDraft(null);setReviewingImport(true);setAcknowledgedReview(null)}}>Continue unsaved review</Button></section> : null}
        <button
          type="button"
          disabled={submitting}
          onClick={() => {
            if (importReview) {
              reviewRequest.current++
              setImportReview({ ...importReview, changes: importReview.changes.map(change => ({ ...change, field: rebaseImportField(change.field, pendingDraft.draft, merged.profile) })) })
            }
            setParseNotes(notes => notes.map(note => ({ ...note, field: rebaseImportField(note.field, pendingDraft.draft, merged.profile) })))
            setMergeOrigin(pendingDraft); setMergeMode('updates'); setMergeChoices([]); setAmbiguousChoices({})
            setSavedBaseline(JSON.stringify(buildPutBody(fromFull(pendingDraft.existing))))
            setEditor({ ...fromFull(merged.profile), work_experience: fromFull(merged.profile).work_experience.map(job => job.id ? job : { ...job, end_date_unconfirmed: !job.end_date && !activeReview.currentRoles?.includes(currentRoleFingerprint(job)) }) })
            setPendingDraft(null)
            setReviewingImport(true)
          }}
          className="mt-6 rounded-card border-2 border-teal bg-white p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
        >
          <span className="flex items-center gap-2">
            <span className="type-label font-semibold text-ink">Compare with my profile</span>
            <span className="rounded-[5px] bg-teal-soft px-1.5 py-0.5 type-caption font-semibold uppercase tracking-wider text-teal">
              Recommended
            </span>
          </span>
          <span className="mt-1.5 block type-helper leading-relaxed text-ink-soft">
            Your saved profile stays unchanged until you save. Review{' '}
            <strong className="text-ink">
              {addedTotal} new {addedTotal === 1 ? 'entry' : 'entries'}
            </strong>{' '}
            from the resume
            {merged.filledFields.length > 0
              ? `, and fills ${merged.filledFields.length} empty ${merged.filledFields.length === 1 ? 'field' : 'fields'}`
              : ''}
            . You can also choose whether to replace individual saved values.
          </span>
        </button>

        <details className="mt-4"><summary className="min-h-11 cursor-pointer type-helper">Advanced — replace entire profile</summary>
        <button
          type="button"
          disabled={submitting}
          onClick={() => {
            setMergeOrigin(null); setMergeChoices([]); setAmbiguousChoices({})
            setSavedBaseline(JSON.stringify(buildPutBody(fromFull(pendingDraft.existing))))
            setEditor(fromDraft(pendingDraft.draft))
            setPendingDraft(null)
            setReviewingImport(true)
          }}
          className="mt-3 rounded-card border border-line bg-white p-5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-alert"
        >
          <span className="type-label font-semibold text-ink">Replace my profile</span>
          <span className="mt-1.5 block type-helper leading-relaxed text-ink-soft">
            Starts fresh from this resume only.
          </span>
          {lostEntries > 0 || losses.fields.length > 0 ? (
            <span className="mt-3 block rounded-ctl border border-alert/40 bg-alert-soft px-3 py-2.5 type-caption leading-relaxed text-alert">
              This removes{' '}
              {lostEntries > 0 ? (
                <strong>
                  {lostEntries} saved {lostEntries === 1 ? 'entry' : 'entries'}
                </strong>
              ) : null}
              {lostEntries > 0 && losses.fields.length > 0 ? ', and clears ' : null}
              {losses.fields.length > 0 ? <strong>{losses.fields.join(', ')}</strong> : null} — a resume
              does not contain {losses.fields.length > 0 ? 'those' : 'them'}.
            </span>
          ) : null}
          {replaceMissing.length > 0 ? (
            <span className="mt-2 block type-caption leading-relaxed text-ink-soft">
              This resume has no <strong className="text-ink">{replaceMissing.join(', ')}</strong> — you&apos;ll
              add {replaceMissing.length === 1 ? 'it' : 'them'} before the new profile is saved.
            </span>
          ) : null}
        </button>
        </details>

        {/* The way out that costs nothing: without it, a reading the user does
            not want would be offered on every visit forever. */}
        <button
          type="button"
          disabled={submitting}
          onClick={keepCurrentProfile}
          className="mt-3 rounded-card border border-line bg-canvas p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
        >
          <span className="type-label font-semibold text-ink">Keep my profile as it is</span>
          <span className="mt-1 block type-helper leading-relaxed text-ink-soft">
            Discards this resume reading. Nothing in your profile changes.
          </span>
        </button>

        {submitting ? <p role="status" className="mt-3 type-helper text-ink-soft">Discarding this resume reading…</p> : null}
        {saveError ? <p role="alert" className="mt-3 type-helper text-alert">{saveError}</p> : null}

        {/* Was "Nothing is saved either way until you press Save on the next
            screen." Both halves are now the other way round (2026-09-11). */}
        <p className="mt-6 text-center type-helper leading-relaxed text-ink-muted">
          Next, review and correct your details on one page. Your saved profile changes only after you confirm that review.
        </p>
      </main>
    )
  }

  if (!loaded || !editor) {
    return (
      <main className="ui-page-default page-gutter mx-auto flex min-h-dvh w-full items-center justify-center bg-canvas">
        <PageSkeleton label="Loading your Career Profile" />
      </main>
    )
  }

  const headlineEntry = profileHeadline(editor.additional_information)
  const headlineValue = headlineEntry?.value ?? editor.target_job_title
  const headlineShown = headlineEntry?.show_on_resume !== false
  const updateHeadline = (value: string, shown = headlineShown) => setEditor(e => e && ({
    ...e,
    additional_information: setProfileHeadline(e.additional_information, value, shown, () => crypto.randomUUID())
      .map(row => row.key ? row : { ...row, key: uid() }),
  }))
  const cancelEditing = () => {
    if (submitting || importProcessing) return
    if (reviewingImport) {
      clearReviewRecovery(reviewStorage())
      const hasPendingReading = resolvesPendingRef.current
      resolvesPendingRef.current = false
      reviewRequest.current++
      setImportReview(null)
      setParseNotes([])
      if (hasPendingReading) {
        void fetch('/api/profile/pending-draft', { method: 'DELETE' }).catch(() => {})
        void fetch('/api/profile/import-review', { method: 'DELETE' }).catch(() => {})
      }
    }
    setEditor(savedSnapshotRef.current ?? emptyEditor())
    setPhotoChange(undefined)
    setReviewingImport(false)
    setAcknowledgedReview(null)
    setCheckedSections({})
    setShowImportIssues(false)
    setSaveError(null)
    setInvalidFields(new Set())
    setSavedBaseline(JSON.stringify(buildPutBody(savedSnapshotRef.current ?? emptyEditor())))
    if (!hasSavedProfile) { setManualEntry(false); window.history.replaceState(null, '', '/profile/import') }
    else if (isReviewRoute) router.replace('/profile')
    else if (inlineSection) dismissInline(inlineSection)
    else showView('summary')
  }
  const saveChanges = (defer = false) => {
    if (importProcessing) return
    if (!hasSavedProfile && !reviewingImport && !loadError) {
      originalReviewRef.current = editor
      setReviewingImport(true)
      setReviewEditing(false)
      setAcknowledgedReview(null)
      // The existing reviewingImport effect updates the URL in place so typed
      // facts stay in this canonical editor until explicit confirmation.
      window.scrollTo({ top: 0 })
      return
    }
    if (reviewingImport) {
      if (!importConfirmed || loadError) return
      if (invalidEditorDates(editor).length) { setSaveError('Correct invalid dates before saving.'); return }
      if (reviewPlan.outstanding.some(check => check.blocking !== false) && !defer) { setShowImportIssues(true); guideToFirstIssue(); return }
      if (reviewPlan.invalid.length) { setShowImportIssues(true); guideToFirstIssue(); return }
      void onSubmit('review')
    } else void onSubmit('stay')
  }
  const saveBar = importProcessing ? null : <div data-profile-save-bar className="profile-save-bar page-gutter sticky bottom-[76px] z-20 flex flex-wrap items-center justify-between gap-3 border-t border-line bg-white/95 py-3 backdrop-blur md:bottom-0">
    <p role="status" aria-live="polite" className={cn('type-helper', saveError ? 'text-alert' : 'text-ink-muted')}>{saveError ?? (submitting ? 'Saving…' : isDirty ? 'You have unsaved changes' : !hasSavedProfile ? 'Not saved yet' : 'All changes saved')}</p>
    <div className="flex gap-2"><Button variant="secondary" size="sm" disabled={submitting} onClick={cancelEditing}>Cancel</Button><Button size="sm" busy={submitting} busyLabel="Saving…" disabled={!!loadError || (reviewingImport && !importConfirmed)} onClick={() => saveChanges()}>Save changes</Button></div>
  </div>
  const parseNotesBlock = importReview ? null : (
    <ParseNotes
      notes={parseNotes}
      jobNames={editor.work_experience.map((w) => w.company)}
      onGo={goToProfilePart}
      onDismiss={() => setParseNotes([])}
    />
  )
  const loadErrorBlock = loadError ? (
    <div className="mx-3 sm:mx-5 mt-4 rounded-ctl border border-alert/30 bg-alert-soft px-3.5 py-3 type-caption text-alert">{loadError}</div>
  ) : null

  if (showIntake) {
    const enterManual = () => {
      if (importProcessing) return
      if (hasSavedProfile) {
        window.history.replaceState(null, '', '/profile?view=details')
        return
      }
      setManualEntry(true)
      setReviewingImport(true)
      window.history.replaceState(null, '', '/profile/review?manual=1')
      window.scrollTo({ top: 0 })
    }
    return <main data-ui-service="profile-intake" data-career-builder="true" className="ui-page-form page-gutter mx-auto w-full bg-canvas py-6 sm:py-8">
      <header className="mb-5">
        <p className="type-helper font-semibold text-teal">Career Profile</p>
        <h1 className="mt-1 type-title text-ink">{importProcessing ? 'Preparing your review' : hasSavedProfile ? 'Update your Career Profile' : 'Build your Career Profile'}</h1>
        <p className="mt-2 type-body text-ink-soft">{importProcessing ? 'Your saved profile changes only after you review and confirm.' : hasSavedProfile ? 'Upload a newer resume, or paste or type it. Compare it with your saved profile before you save.' : 'Choose how to add your details. You’ll review them before saving.'}</p>
      </header>
      {loadErrorBlock}
      <ResumeImport initialMode={initialImportMode} collapsible={false} updatingProfile={hasSavedProfile} onDraft={ingestDraft} onSourceReady={retainReviewSource} onFillManually={enterManual} onProcessingChange={observeImportProcessing} />
      {hasSavedProfile && !importProcessing ? <Button className="mt-4" variant="secondary" onClick={enterManual}>Cancel import</Button> : null}
    </main>
  }


  if (isReviewRoute && !reviewingImport) return <main className={MAIN_CLASS}><div className="page-gutter py-8"><h1 className="type-title text-ink">Resume Review</h1><p className="mt-3 type-body text-ink-soft">No resume reading is waiting for confirmation. Your saved profile is unchanged.</p><Link className={buttonVariants({ variant: 'secondary' })+' mt-4'} href="/profile">Open Career Profile</Link></div></main>

  // ---- Completeness ---------------------------------------------------------
  if (view === 'completeness') {
    return (
      <main data-ui-service="profile" className={MAIN_CLASS}>
        <ViewHeader
          eyebrow="Completeness"
          title="Profile completeness"
          description="Review missing details. Edit Career Profile to make changes."
          onBack={() => showView('summary')}
          backLabel="Profile"
        />
        <CompletenessView
          score={readiness.score}
          categoryCopy={categoryCopy}
          sections={sectionBlocks}
          missing={improveMissing}
          onOpenSection={(sectionId) => goToProfilePart({ sectionId })}
          onFix={(field) => goToProfilePart({ field })}
        />
        <div className="pb-8" />
      </main>
    )
  }

  // ---- Gulf Readiness -------------------------------------------------------
  if (view === 'readiness') {
    return (
      <main data-ui-service="profile" className={MAIN_CLASS}>
        <ViewHeader
          eyebrow="Gulf Readiness"
          title="Gulf Readiness"
          description="Your score and next improvements."
          onBack={() => showView('summary')}
          backLabel="Profile"
        />
        <GulfReadinessView
          gulf={gulfReadiness}
          gulfSectionFor={gulfSectionFor}
          onFix={(field) => goToProfilePart({ field })}
          onOpenSection={(sectionId) => goToProfilePart({ sectionId })}
          // Saves first, so edits made here are never left behind, and the
          // required-field check still runs (the old "Build a CV for a job").
          onApply={() => router.push('/optimize/target')}
          applyBusy={submitting}
        />
        <div className="pb-8" />
      </main>
    )
  }


  const resumeUpdateSection = (action: React.ReactNode) => <section data-profile-resume-update aria-labelledby="profile-resume-update-title" className="mt-4 min-w-0 rounded-card border border-line bg-teal-soft/20 p-4 sm:p-5">
    <h2 id="profile-resume-update-title" className="type-section text-ink">Update your Career Profile</h2>
    <p className="mt-1 type-helper leading-relaxed text-ink-soft">Upload a newer resume, or paste or type it. We’ll show what’s new and what’s different. Keep your saved details or replace them one by one. Nothing changes until you save.</p>
    <div className="mt-3">{action}</div>
  </section>

  const proposedUpdates = mergeOrigin ? buildProposedProfileUpdates(mergeOrigin.existing, mergeOrigin.draft) : null
  const chooseUpdate = (update: ProposedProfileUpdate, accept: boolean) => {
    if (mergeMode !== 'updates') return
    setEditor(previous => previous && applyProposedEditorUpdate(previous, update, accept))
    setMergeChoices(previous => accept ? [...new Set([...previous,update.id])] : previous.filter(id=>id!==update.id))
  }
  const changeMergeMode = (mode: 'add'|'updates') => {
    if (mode === 'add' && mergeChoices.length) {
      setEditor(previous => previous && (proposedUpdates?.updates ?? []).filter(update=>mergeChoices.includes(update.id)).reduce((next,update)=>applyProposedEditorUpdate(next,update,false),previous))
      setMergeChoices([])
    }
    setMergeMode(mode)
  }
  const unresolvedAmbiguities = proposedUpdates?.additions.ambiguousWork.filter(row => !ambiguousChoices[row.incomingIndex]) ?? []
  const mergePanel = proposedUpdates ? <section id="v4-proposed-updates" tabIndex={-1} className="mb-5 rounded-xl border border-line bg-white p-4" aria-labelledby="v4-merge-title">
    <h2 id="v4-merge-title" className="type-section text-ink">Compare with your saved profile</h2>
    <fieldset className="mt-3 flex flex-wrap gap-3"><legend className="sr-only">Import mode</legend><label className="min-h-11 flex items-center gap-2"><input type="radio" name="v4-import-mode" checked={mergeMode==='add'} onChange={()=>changeMergeMode('add')} />Add new information</label><label className="min-h-11 flex items-center gap-2"><input type="radio" name="v4-import-mode" checked={mergeMode==='updates'} onChange={()=>changeMergeMode('updates')} />Review proposed updates</label></fieldset>
    <p className="type-helper text-ink-soft">Leave a replacement unchecked to keep your saved value. Review or remove new entries in their sections below. Nothing changes until you save.</p>
    {proposedUpdates.updates.length ? <details className="mt-3" open={mergeMode === 'updates'}><summary className="min-h-11 cursor-pointer type-label">{proposedUpdates.updates.length} proposed updates — keep saved by default</summary>{proposedUpdates.updates.map(update=><div key={update.id} className="mt-3 border-t border-line pt-3"><h3 className="type-label">{update.label}</h3><p className="type-helper">Saved: {Object.entries(update.before).filter(([key])=>!key.endsWith('_precision')).map(([,value])=>Array.isArray(value)?value.join(' · '):String(value??'Not supplied')).join(' · ')}</p><p className="type-helper">From resume: {Object.entries(update.after).filter(([key])=>!key.endsWith('_precision')).map(([,value])=>Array.isArray(value)?value.join(' · '):String(value??'Not supplied')).join(' · ')}</p><label className="min-h-11 flex items-center gap-2"><input type="checkbox" checked={mergeChoices.includes(update.id)} disabled={mergeMode!=='updates'} onChange={event=>chooseUpdate(update,event.target.checked)} />Use resume value for {update.label}</label></div>)}</details> : null}
    {proposedUpdates.additions.ambiguousWork.map(row=><div key={row.incomingIndex} className="mt-3 rounded-lg border border-line p-3"><h3 className="type-label">Possible repeated role: {String(row.incoming.role??'Role')} — {String(row.incoming.company??'Employer')}</h3><p className="type-helper">The dates do not establish whether this is a separate tenure. Your saved role has been kept. Choose what to do with this incoming entry.</p><pre className="mt-2 whitespace-pre-wrap break-words type-helper">{JSON.stringify(row.incoming,null,2)}</pre><div className="flex flex-wrap gap-2"><Button variant="secondary" size="sm" disabled={ambiguousChoices[row.incomingIndex]==='add'} onClick={()=>{setAmbiguousChoices(previous=>({...previous,[row.incomingIndex]:'keep'}))}}>Keep saved role</Button><Button variant="secondary" size="sm" disabled={Boolean(ambiguousChoices[row.incomingIndex])} onClick={()=>{setEditor(previous=>previous&&({...previous,work_experience:[...previous.work_experience,ws({...row.incoming,id:undefined})]}));setAmbiguousChoices(previous=>({...previous,[row.incomingIndex]:'add'}))}}>Add as separate role</Button></div>{ambiguousChoices[row.incomingIndex] ? <p role="status" className="type-helper">{ambiguousChoices[row.incomingIndex]==='add'?'Added as a separate unsaved role.':'Saved role kept; incoming entry not added.'}</p>:null}</div>)}
  </section> : null

  const rowActions = (table: 'work_experience' | 'education' | 'skills' | 'certifications', key: string, name: string, index: number) => <RowActions name={name} index={index} count={editor[table].length} onMove={direction => {
    setEditor(previous => { if (!previous) return previous; const rows=[...previous[table]]; const from=rows.findIndex(row => row.key===key); const to=from+direction; if(from<0||to<0||to>=rows.length)return previous; [rows[from],rows[to]]=[rows[to],rows[from]]; return {...previous,[table]:rows} })
    setRowNotice(`${name} moved ${direction === -1 ? 'up' : 'down'}.`)
    requestAnimationFrame(() => {document.querySelector<HTMLButtonElement>(`[aria-label="Actions for ${CSS.escape(name)}"]`)?.focus()})
  }} onRemove={() => {removedRowRef.current={table,row:editor[table].find(row=>row.key===key)!,index}; setEditor(previous => previous && ({...previous,[table]:previous[table].filter(row=>row.key!==key)})); setRowNotice(`${name} removed. You can undo this removal before saving.`)}} onUndo={() => { const baseline=originalReviewRef.current?.[table].find(row=>row.key===key || ('id' in row && row.id && editor[table].find(current=>current.key===key)?.id===row.id)); if(baseline)setEditor(previous=>previous && ({...previous,[table]:previous[table].map(row=>row.key===key?{...baseline,key}:row)})); setRowNotice(`Changes to ${name} undone.`) }} />

  // Keep same-tab review decisions alive while the canonical editor is open.
  // Browser storage is optional reload recovery, not a requirement for editing.
  const editorSections = (<>
        {/* IDENTITY & CONTACT — the card header opens Profile settings, the
            per-field "what appears on your CV" screen (was /profile/visibility). */}
        <CardSection
          {...sectionProps('sec_identity')} validationState={guidedState('sec_identity')} validationMessage={guidedMessage('sec_identity')}
          title="Personal & Contact Details"
          helper={reviewingImport ? "Name, contact details and personal facts. Edit only what you know." : undefined}
          action={reviewingImport ?
            <button
              type="button"
              onClick={() => { const panel = document.getElementById('profile-visibility') as HTMLDetailsElement | null; if (panel) { panel.open = true; panel.scrollIntoView({ behavior: 'smooth', block: 'start' }) } }}
              className="-mx-1 inline-flex min-h-11 items-center px-1 type-helper font-semibold text-teal underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
            >
              What appears on your resume →
            </button>
          : undefined
          }
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="f_full_name"
              label="Full name"
              placeholder="e.g. Satish Kumar Jaiswal"
              helper="Use your name as it appears on your passport."
              value={editor.full_name}
              onChange={(e) => setField({ full_name: e.target.value })}
              error={invalidFields.has('full_name') && requiredMissing(editor).some(item => item.key === 'full_name') ? 'Full name is required.' : undefined}
              className="sm:col-span-2"
            />
            <PhoneField
              id="f_phone"
              label="Phone"
              error={invalidFields.has('phone') && requiredMissing(editor).some(item => item.key === 'phone') ? 'Enter a valid phone number.' : undefined}
              helper="Pick your country code, then the number without it."
              dial={phoneParts.dial}
              number={phoneParts.number}
              onDialChange={(v) => { setPhoneDraftDial(v); setPhone(v, phoneParts.number) }}
              onNumberChange={(v) => setPhone(phoneParts.dial, v)}
            />
            <div className="space-y-2">
              <p id="whatsapp-choice-label" className="field-label">WhatsApp · optional</p>
              <p className="field-hint">{editor.whatsapp ? editor.whatsapp.replace(/\D/g, '') === editor.phone.replace(/\D/g, '') ? 'Same as your phone number' : editor.whatsapp : 'No WhatsApp number recorded'}</p>
              <div className="ui-choice-group" role="group" aria-labelledby="whatsapp-choice-label">
                <button type="button" className={`${buttonVariants({ variant: 'secondary', size: 'sm' })} ui-choice-button`} aria-pressed={!editWhatsapp && Boolean(editor.whatsapp) && editor.whatsapp.replace(/\D/g, '') === editor.phone.replace(/\D/g, '')} disabled={!editor.phone.trim()} onClick={() => { setField({ whatsapp: editor.phone }); setEditWhatsapp(false); setWhatsappCleared(false) }}>Same as phone</button>
                <button type="button" className={`${buttonVariants({ variant: 'secondary', size: 'sm' })} ui-choice-button`} aria-pressed={editWhatsapp || Boolean(editor.whatsapp) && editor.whatsapp.replace(/\D/g, '') !== editor.phone.replace(/\D/g, '')} onClick={() => { setEditWhatsapp(true); setWhatsappCleared(false) }}>Different number</button>
                <button type="button" className={`${buttonVariants({ variant: 'secondary', size: 'sm' })} ui-choice-button`} aria-pressed={whatsappCleared && !editWhatsapp && !editor.whatsapp} onClick={() => { setField({ whatsapp: '' }); setEditWhatsapp(false); setWhatsappCleared(true) }}>I don’t use WhatsApp</button>
              </div>
              {editWhatsapp ? <>
                <PhoneField
                  id="f_whatsapp"
                  label="Different WhatsApp number"
                  helper="Enter your WhatsApp number with its country code."
                  dial={whatsappParts.dial}
                  number={whatsappParts.number}
                  onDialChange={(v) => { setWhatsappDraftDial(v); setWhatsapp(v, whatsappParts.number) }}
                  onNumberChange={(v) => setWhatsapp(whatsappParts.dial, v)}
                />
                <button type="button" className={buttonVariants({ variant: 'secondary', size: 'sm' })} onClick={() => setEditWhatsapp(false)}>Done</button>
              </> : null}
            </div>
            <TextField
              id="f_email"
              label="Email"
              type="email"
              inputMode="email"
              autoComplete="email"
              placeholder="you@example.com"
              error={invalidFields.has('email') && requiredMissing(editor).some(item => item.key === 'email') ? 'Enter a valid email address.' : undefined}
              helper="Use one you check daily."
              value={editor.email}
              onChange={(e) => setField({ email: e.target.value })}
            />
            <Input tone="light"
              id="f_current_location"
              label="Current location"
              placeholder="e.g. Dammam, Saudi Arabia"
              hint="City and country. Recruiters filter on it."
              value={editor.current_location}
              onChange={(e) => setField({ current_location: e.target.value })}
            />
            <details className="studio-contact-extras sm:col-span-2">
              <summary>Personal & Gulf details</summary><div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <TextField
                id="f_professional_headline"
                label="Professional headline"
                placeholder="e.g. Senior Mechanical Engineer · Project Delivery"
                maxLength={200}
                helper="Appears beneath your name. Use your own professional title; your application target and employment titles stay separate."
                value={headlineValue}
                onChange={e => updateHeadline(e.target.value)}
              />
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <label className="flex min-h-11 items-center gap-2 type-helper text-ink-soft">
                  <input type="checkbox" checked={headlineShown} onChange={e => updateHeadline(headlineValue, e.target.checked)} className="size-4 accent-teal" />
                  Show headline beneath my name
                </label>
                {!headlineValue.trim() && editor.work_experience.some(w => w.role.trim()) ? (
                  <button type="button" className="min-h-11 type-helper font-semibold text-teal" onClick={() => updateHeadline(editor.work_experience.find(w => w.role.trim())!.role)}>
                    Use a title from my experience
                  </button>
                ) : null}
              </div>
            </div>
            <Input tone="light"
              id="f_nationality"
              label="Nationality"
              placeholder="e.g. Indian"
              value={editor.nationality}
              onChange={(e) => setField({ nationality: e.target.value })}
            />
            <Input tone="light"
              id="f_linkedin_url"
              label="LinkedIn URL"
              optional
              type="text"
              inputMode="url"
              aria-invalid={editor.linkedin_url.trim() && !validProfileLinkedIn(editor.linkedin_url) ? true : undefined}
              aria-describedby={editor.linkedin_url.trim() && !validProfileLinkedIn(editor.linkedin_url) ? 'linkedin-format-warning' : undefined}
              className={editor.linkedin_url.trim() && !validProfileLinkedIn(editor.linkedin_url) ? 'border-alert' : undefined}
              placeholder="linkedin.com/in/your-name"
              value={editor.linkedin_url}
              onChange={(e) => { setGuidedSections(previous => [...new Set([...previous, 'sec_identity'])]); setField({ linkedin_url: e.target.value }) }}
            />
            {editor.linkedin_url.trim() && !validProfileLinkedIn(editor.linkedin_url) ? <p id="linkedin-format-warning" data-linkedin-warning role="status" className="type-helper text-alert">This does not look like a LinkedIn address. You can keep it and still save your profile.</p> : null}
            <DateField
              id="f_date_of_birth"
              label="Date of birth"
              precision="day"
              helper="Many Gulf employers require this on the resume itself."
              value={editor.date_of_birth}
              onChange={(e) => setField({ date_of_birth: e.target.value })}
            />
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="f_passport_type">Passport type</FieldLabel>
              <select
                id="f_passport_type"
                className={selectClass}
                value={editor.passport_type}
                onChange={(e) => setField({ passport_type: e.target.value })}
              >
                <option value="">Choose ECR or Non-ECR</option>
                <option value="ECR">ECR</option>
                <option value="Non-ECR">Non-ECR</option>
              </select>
            </div>
            <DateField
              id="f_passport_validity_date"
              label="Passport valid until"
              precision="day"
              helper="Employers check you have enough validity left to process a work visa."
              value={editor.passport_validity_date}
              onChange={(e) => setField({ passport_validity_date: e.target.value })}
            />
            <Input tone="light"
              id="f_visa_status"
              label="Visa status"
              placeholder="e.g. Iqama holder, Visit visa, None"
              value={editor.visa_status}
              onChange={(e) => setField({ visa_status: e.target.value })}
            />
            <Input tone="light"
              id="f_notice_period"
              label="Notice period"
              placeholder="e.g. 30 days, Immediate"
              value={editor.notice_period}
              onChange={(e) => setField({ notice_period: e.target.value })}
            />
            <div className="sm:col-span-2">
              {/* Three answers, not an on/off switch: "not answered" stays empty and
                  prints nothing on the CV (launch audit 2026-10-02). */}
              <FieldLabel htmlFor="f_visa_transferable">Can your visa be transferred to a new employer?</FieldLabel>
              <select
                id="f_visa_transferable"
                className={selectClass}
                value={editor.visa_transferable === null ? '' : editor.visa_transferable ? 'yes' : 'no'}
                onChange={(e) => setField({ visa_transferable: e.target.value === '' ? null : e.target.value === 'yes' })}
              >
                <option value="">Not answered — not shown on my resume</option>
                <option value="yes">Yes, it can be transferred</option>
                <option value="no">No</option>
              </select>
              <p className="mt-1 type-helper leading-snug text-ink-soft">Your Iqama or work visa moving to a new employer without you leaving the country. Shown on your resume only if you answer.</p>
            </div>
            {/* GULF PAPERWORK (Gulf Readiness v2, 2026-10-01, migration 060).
                Optional and private: they drive the readiness verdict and the
                paperwork steps, and never appear on a CV. "Not answered" is
                "not checked" in the verdict, never a failure. */}
            <div className="mt-2 flex flex-col gap-0.5 sm:col-span-2">
              <p className="type-helper font-semibold text-ink">Gulf paperwork</p>
              <p className="type-helper leading-snug text-ink-soft">
                Optional and private — never shown on your resume. Your Gulf Readiness uses it to tell you what is left before an employer can hire you.
              </p>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="f_degree_attestation">Degree attestation</FieldLabel>
              <select
                id="f_degree_attestation"
                className={selectClass}
                value={editor.degree_attestation}
                onChange={(e) => setField({ degree_attestation: e.target.value })}
              >
                <option value="">Not answered yet</option>
                <option value="done">Attested</option>
                <option value="in_progress">In progress</option>
                <option value="not_started">Not started</option>
                <option value="not_needed">Not needed for my job</option>
              </select>
              <p className="type-helper leading-snug text-ink-muted">Skilled Gulf work permits need your degree attested (home country, then the embassy).</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="f_professional_licence">Professional licence</FieldLabel>
              <select
                id="f_professional_licence"
                className={selectClass}
                value={editor.professional_licence}
                onChange={(e) => setField({ professional_licence: e.target.value })}
              >
                <option value="">Not answered yet</option>
                <option value="done">Licensed or eligible</option>
                <option value="in_progress">Exam or application in progress</option>
                <option value="not_started">Not started</option>
                <option value="not_needed">Not needed for my job</option>
              </select>
              <p className="type-helper leading-snug text-ink-muted">For regulated jobs — nurses, doctors, pharmacists (DHA, DOH, SCFHS…), engineers in Saudi (SCE).</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="f_saudi_verification">Saudi professional verification</FieldLabel>
              <select
                id="f_saudi_verification"
                className={selectClass}
                value={editor.saudi_verification}
                onChange={(e) => setField({ saudi_verification: e.target.value })}
              >
                <option value="">Not answered yet</option>
                <option value="done">Verified / test passed</option>
                <option value="in_progress">In progress</option>
                <option value="not_started">Not started</option>
                <option value="not_needed">Not applying to Saudi</option>
              </select>
              <p className="type-helper leading-snug text-ink-muted">Needed for most Saudi work visas: QVP for qualifications, SVP skills test for trades.</p>
            </div>
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="f_arabic_level">Arabic</FieldLabel>
              <select
                id="f_arabic_level"
                className={selectClass}
                value={editor.arabic_level}
                onChange={(e) => setField({ arabic_level: e.target.value })}
              >
                <option value="">Not answered yet</option>
                <option value="none">None yet</option>
                <option value="basic">Basic</option>
                <option value="conversational">Conversational</option>
                <option value="fluent">Fluent</option>
                <option value="native">Native</option>
              </select>
              <p className="type-helper leading-snug text-ink-muted">A plus for many Gulf roles — basic counts too.</p>
            </div>
            {editor.photo_url ? (
              <div className="sm:col-span-2">
                <ConfirmToggle
                  id="f_photo_checklist_confirmed"
                  label="My photo is professional"
                  hint={`${PHOTO_CHECKLIST.join(' · ')}. Most Gulf employers expect a professional photo on the resume.`}
                  checked={editor.photo_checklist_confirmed}
                  onChange={(v) => setField({ photo_checklist_confirmed: v })}
                />
              </div>
            ) : null}
              </div>
            </details>
          </div>
        </CardSection>

        {/* DRIVING LICENSE — TASK-068. Grouped with the Passport/Visa fields
            (the same identity-and-relocation grouping). has_driving_license is
            a genuine tri-state: null = not answered, true = yes, false = explicit
            no. The select must NOT default the unanswered state to a coerced
            "no" (docs/GCC_READINESS_JOB_MATCH.md §5). Readiness/Match input only
            — deliberately no field_visibility toggle (TASK-067 scope decision). */}
        <CardSection
          {...sectionProps('sec_license')} validationState={guidedState('sec_license')} validationMessage={guidedMessage('sec_license')}
          title="Professional Licences & Approvals"
          helper="Record relevant licences and approvals only. Add professional registrations and client approvals in the specialist blocks below."
        >
          <button type="button" className={buttonVariants({ variant: 'secondary', size: 'sm' })} onClick={() => goToProfilePart({ sectionId: 'sec_additional', categoryBlock: 'licences' })}>Add or review professional registrations & approvals</button>
          <div className="mt-4 flex flex-col gap-1.5">
            <FieldLabel htmlFor="f_has_driving_license">Do you have a driving license?</FieldLabel>
            <select
              id="f_has_driving_license"
              className={selectClass}
              value={editor.has_driving_license === null ? '' : editor.has_driving_license ? 'yes' : 'no'}
              onChange={(e) =>
                setField({
                  has_driving_license: e.target.value === '' ? null : e.target.value === 'yes',
                })
              }
            >
              <option value="">Not answered yet</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </div>
          {editor.has_driving_license === true ? (
            <div className="grid gap-3">
              <Input tone="light"
                id="f_driving_license_country"
                label="Country issued"
                placeholder="e.g. Saudi Arabia, India"
                value={editor.driving_license_country}
                onChange={(e) => setField({ driving_license_country: e.target.value })}
              />
              <Input tone="light"
                id="f_driving_license_category"
                label="Category / type"
                placeholder="e.g. Light vehicle"
                value={editor.driving_license_category}
                onChange={(e) => setField({ driving_license_category: e.target.value })}
              />
              <DateField
                id="f_driving_license_validity_date"
                label="Valid until"
                precision="day"
                value={editor.driving_license_validity_date}
                onChange={(e) => setField({ driving_license_validity_date: e.target.value })}
              />
            </div>
          ) : null}
        </CardSection>

        {/* PROFESSIONAL SUMMARY — the user's OWN summary, source of the diff */}
        <CardSection
          {...sectionProps('sec_summary')} validationState={guidedState('sec_summary')} validationMessage={guidedMessage('sec_summary')}
          title="Professional Summary / Career Objective"
          helper="The first thing a recruiter reads. Two or three sentences — the optimizer reframes it per job, never changing your facts."
        >
          <textarea
            id="f_professional_summary"
            className={cn(textareaClass, 'min-h-[110px]')}
            rows={5}
            value={editor.professional_summary}
            onChange={(e) => setField({ professional_summary: e.target.value })}
            placeholder="A short summary of who you are and what you bring."
          />
          <p className="field-hint">
            This stays yours — the AI never writes into it. When you build a resume for a job, you see
            your words and the new ones side by side.
          </p>
        </CardSection>

        {/* WORK EXPERIENCE */}
        <CardSection
          {...sectionProps('sec_work_experience')} validationState={guidedState('sec_work_experience')} validationMessage={guidedMessage('sec_work_experience')}
          title="Work experience"
          helper="Jobs, internships, apprenticeships, freelance and self-employment. Keep the actual employer separate from the client or project in your description."
          badge={editor.work_experience.length ? `${editor.work_experience.length} found` : undefined}
          action={
              <button
                type="button"
                onClick={addWork}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                <span aria-hidden="true">+</span> Add
              </button>
            }
        >
          <div className="flex flex-col gap-4">
            {(reviewingImport ? editor.work_experience : sortedWorkRoles(editor.work_experience)).map((w, i) => (
              <WorkExperienceItem key={w.key} role={w} number={i + 1} open={expandedWorkKey === w.key} onToggle={() => setExpandedWorkKey(key => key === w.key ? null : w.key)}>
                <div className="flex items-center justify-between">
                  <span className="type-helper font-semibold text-sec-experience">
                    {w.role.trim() || `Role ${i + 1}`}
                  </span>
                  {rowActions('work_experience', w.key, w.role || w.company || `Role ${i + 1}`, i)}
                </div>
                <Input id={`f_work_role_${w.key}`} tone="light" label="Role" placeholder="e.g. Senior Instrument Engineer" value={w.role} onChange={(e) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { role: e.target.value }) }))} />
                <Input id={`f_work_experience_${w.key}_company`} tone="light" label="Employer / your business" placeholder="e.g. Bechtel · use Self-employed if applicable" value={w.company} onChange={(e) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { company: e.target.value }) }))} />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <PrecisionDateField id={`f_work_start_${w.key}`} label="Start" value={w.start_date} precision={w.start_date_precision} onChange={(value, precision) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { start_date: value, start_date_precision: precision }) }))} />
                  <PrecisionDateField id={`f_work_end_${w.key}`} label="End" helper="If the end date is unknown, keep it blank. Confirm a current role separately." value={w.end_date} precision={w.end_date_precision} onChange={(value, precision) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { end_date: value, end_date_precision: precision, end_date_unconfirmed: !value }) }))} />
                </div>
                {w.end_date_unconfirmed && !w.end_date && <div className="rounded-ctl border border-alert bg-alert-soft p-3 text-alert"><p className="type-helper">Current or ended status needs an update. Add the end date above, or confirm this is your current role.</p><button type="button" className={buttonVariants({variant:'secondary',size:'sm'})} onClick={() => setEditor(s => s && ({...s,work_experience:updateList(s.work_experience,w.key,{end_date_unconfirmed:false})}))}>This is my current role</button></div>}
                <Input tone="light" label="Location" placeholder="e.g. Abu Dhabi, UAE" value={w.location} onChange={(e) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { location: e.target.value }) }))} />
                <div className="flex flex-col gap-1.5">
                  <FieldLabel htmlFor={`f_work_gcc_${w.key}`}>Was this role in the Gulf?</FieldLabel>
                  <select
                    id={`f_work_gcc_${w.key}`}
                    className={selectClass}
                    value={w.gcc_country}
                    onChange={(e) =>
                      setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { gcc_country: e.target.value }) }))
                    }
                  >
                    <option value="">Not GCC-based</option>
                    {GULF_COUNTRIES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </div>
                {w.role.trim() && !w.description.trim() && (!w.highlights.trim() || dutiesAdded.has(w.key)) ? (
                  <TypicalDuties
                    role={w.role.trim()}
                    onAdd={(lines) => {
                      setDutiesAdded((set) => new Set(set).add(w.key))
                      setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { highlights: lines.join('\n') }) }))
                    }}
                  />
                ) : null}
                <label className="flex flex-col gap-1.5">
                  <span className="field-label">Work context & responsibilities</span>
                  <textarea
                    rows={3}
                    className={textareaClass}
                    id={`f_work_experience_${w.key}_description`}
                    placeholder="Include employment type (e.g. internship or freelance), client/project where relevant, and what you actually did."
                    value={w.description}
                    onChange={(e) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { description: e.target.value }) }))}
                  />
                </label>
                <label className="flex flex-col gap-1.5">
                  <span className="field-label">Key results</span>
                  <textarea
                    rows={3}
                    className={textareaClass}
                    placeholder={'One per line, e.g.\nCut rework by 18% with a new isometric check\nZero LTI across 1.2M man-hours'}
                    id={`f_work_experience_${w.key}_highlights`}
                    value={w.highlights}
                    onChange={(e) => setEditor((s) => s && ({ ...s, work_experience: updateList(s.work_experience, w.key, { highlights: e.target.value }) }))}
                  />
                  <span className="field-hint">One result per line. Numbers get noticed.</span>
                </label>
              </WorkExperienceItem>
            ))}
            <AddRowButton label="Add another role" onClick={addWork} />
          </div>
        </CardSection>

        {/* EMPLOYMENT GAPS — read-only display from GET /api/profile's
            `employment_gaps` (TASK-067). Informational only — no score, no
            penalty, no red/green indicator; see lib/employmentGaps.ts's header.
            An empty array renders nothing (silence is correct here, not a
            manufactured "no gaps!"). */}
        {employmentGapsStatus === 'insufficient_precision' ? <p className="rounded-lg border border-line bg-white p-3 type-helper text-ink-soft">Employment-gap dates cannot be established from the available date precision. This does not mean there are no gaps, and it is not scored.</p> : null}
        {employmentGaps.length > 0 ? (
          <div className="flex flex-col gap-2 rounded-ctl border border-line/70 bg-white px-3.5 py-3">
            <span className="type-caption font-semibold text-ink-soft">
              Employment gaps &mdash; just for your awareness
            </span>
            {employmentGaps.map((g, i) => (
              <p key={i} className="type-helper leading-snug text-ink-muted">
                We noticed a {g.gapMonths}-month gap between {g.precedingCompany || 'a previous role'} and{' '}
                {g.followingCompany || 'your next role'}. This isn&rsquo;t scored &mdash; just something to be aware of.
              </p>
            ))}
          </div>
        ) : null}

        {/* EDUCATION */}
        <CardSection
          {...sectionProps('sec_education')} validationState={guidedState('sec_education')} validationMessage={guidedMessage('sec_education')}
          title="Education & Qualifications"
          helper="Include the awarding institution — employers often verify it."
          badge={editor.education.length ? `${editor.education.length} found` : undefined}
          action={
              <button
                type="button"
                onClick={addEducation}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                <span aria-hidden="true">+</span> Add
              </button>
            }
        >
          <div className="flex flex-col gap-3">
            {editor.education.map((x, i) => (
              <ProfileRecord
                key={x.key}
                number={i + 1}
                title={x.degree.trim() || `Qualification ${i + 1}`}
                summary={x.institution.trim() || 'Add the awarding institution'}
                lines={[
                  ...(x.field_of_study.trim() ? [{ text: x.field_of_study.trim() }] : []),
                  ...(x.end_year.trim() ? [{ text: `Completed ${x.end_year.trim()}` }] : []),
                  ...(!x.degree.trim() || !x.institution.trim() ? [{ text: 'Missing degree or institution', muted: true }] : []),
                ]}
                status={!x.degree.trim() || !x.institution.trim() ? 'attention' : 'complete'}
                open={expandedRecordKey.education === x.key}
                onToggle={() => toggleRecord('education', x.key)}
                actions={rowActions('education', x.key, x.degree || `Qualification ${i + 1}`, i)}
              >
                <Input id={`f_education_${x.key}_degree`} tone="light" label="Degree" placeholder="e.g. B.Tech" value={x.degree} onChange={(e) => setEditor((s) => s && ({ ...s, education: updateList(s.education, x.key, { degree: e.target.value }) }))} />
                <Input id={`f_education_${x.key}_institution`} tone="light" label="Institution" placeholder="e.g. UPTU" value={x.institution} onChange={(e) => setEditor((s) => s && ({ ...s, education: updateList(s.education, x.key, { institution: e.target.value }) }))} />
                <Input id={`f_education_${x.key}_field_of_study`} tone="light" label="Field of study / study status" placeholder="e.g. Electronics · Ongoing, expected 2027" value={x.field_of_study} onChange={(e) => setEditor((s) => s && ({ ...s, education: updateList(s.education, x.key, { field_of_study: e.target.value }) }))} />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <PrecisionDateField id={`f_education_${x.key}_start_year`} label="Start year" yearOnly value={x.start_year} onChange={value => setEditor((s) => s && ({ ...s, education: updateList(s.education, x.key, { start_year: value }) }))} />
                  <PrecisionDateField id={`f_education_${x.key}_end_year`} label="End year" yearOnly value={x.end_year} onChange={value => setEditor((s) => s && ({ ...s, education: updateList(s.education, x.key, { end_year: value }) }))} />
                </div>
              </ProfileRecord>
            ))}
            <AddRowButton label="Add another qualification" onClick={addEducation} />
          </div>
          <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => goToProfilePart({ sectionId: 'sec_additional', categoryBlock: 'education' })}>Add or review additional education or study-status details</button>
        </CardSection>

        {/* SKILLS */}
        <CardSection
          {...sectionProps('sec_skills')} validationState={guidedState('sec_skills')} validationMessage={guidedMessage('sec_skills')}
          title="Skills & Tools"
          helper="Only what you actually worked with. The optimizer reorders these per job, never adds to them."
          badge={editor.skills.length ? `${editor.skills.length} found` : undefined}
          action={
              <button
                type="button"
                onClick={addSkill}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                <span aria-hidden="true">+</span> Add
              </button>
            }
        >
          <div className="flex flex-col gap-2">
            {editor.skills.map((s, i) => (
              <div key={s.key} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2" data-skill-edit-row>
                <span className="w-5 shrink-0 text-right type-caption font-semibold text-sec-skills">{i + 1}</span>
                <Input tone="light" id={`f_skills_${s.key}_name`}
                  value={s.name}
                  placeholder="e.g. Piping stress analysis (CAESAR II)"
                  aria-label={`Skill ${i + 1}`}
                  onChange={(e) => setEditor((st) => st && ({ ...st, skills: updateList(st.skills, s.key, { name: e.target.value }) }))}
                />
                {rowActions('skills', s.key, s.name || `Skill ${i + 1}`, i)}
              </div>
            ))}
            <AddRowButton label="Add another skill" onClick={addSkill} />
          </div>
          <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => goToProfilePart({ sectionId: 'sec_additional', categoryBlock: 'skills' })}>Add or review software and system details</button>
        </CardSection>

        {/* CERTIFICATIONS */}
        <CardSection
          {...sectionProps('sec_certifications')} validationState={guidedState('sec_certifications')} validationMessage={guidedMessage('sec_certifications')}
          title="Certifications & Training"
          helper="Certificates, short courses and vocational training. Add the provider and dates when known; never invent an expiry."
          badge={editor.certifications.length ? `${editor.certifications.length} found` : undefined}
          action={
              <button
                type="button"
                onClick={addCertification}
                className={buttonVariants({ variant: 'ghost', size: 'sm' })}
              >
                <span aria-hidden="true">+</span> Add
              </button>
            }
        >
          <div className="flex flex-col gap-3">
            {editor.certifications.map((c, i) => (
              <ProfileRecord
                key={c.key}
                number={i + 1}
                title={c.name.trim() || `Certification ${i + 1}`}
                summary={c.issuer.trim() || 'Add the issuing organisation'}
                lines={[
                  ...(c.issue_date ? [{ text: `Issued ${c.issue_date}` }] : []),
                  ...(c.expiry_date ? [{ text: `Expires ${c.expiry_date}` }] : []),
                  ...(!c.issuer.trim() ? [{ text: 'Issuer not stated in your resume', muted: true }] : []),
                ]}
                status={c.issuer.trim() ? 'complete' : 'attention'}
                statusLabel="Verify"
                open={expandedRecordKey.certifications === c.key}
                onToggle={() => toggleRecord('certifications', c.key)}
                actions={rowActions('certifications', c.key, c.name || `Certificate ${i + 1}`, i)}
              >
                <Input id={`f_certifications_${c.key}_name`} tone="light" label="Name" placeholder="e.g. Functional Safety (IEC 61511)" value={c.name} onChange={(e) => setEditor((s) => s && ({ ...s, certifications: updateList(s.certifications, c.key, { name: e.target.value }) }))} />
                <Input id={`f_certifications_${c.key}_issuer`} tone="light" label="Issuer" placeholder="e.g. TÜV Rheinland" value={c.issuer} onChange={(e) => setEditor((s) => s && ({ ...s, certifications: updateList(s.certifications, c.key, { issuer: e.target.value }) }))} />
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <PrecisionDateField id={`f_cert_issue_${c.key}`} label="Issued" value={c.issue_date} precision={c.issue_date_precision} onChange={(value, precision) => setEditor((s) => s && ({ ...s, certifications: updateList(s.certifications, c.key, { issue_date: value, issue_date_precision: precision }) }))} />
                  <PrecisionDateField id={`f_cert_expiry_${c.key}`} label="Expires" value={c.expiry_date} precision={c.expiry_date_precision} onChange={(value, precision) => setEditor((s) => s && ({ ...s, certifications: updateList(s.certifications, c.key, { expiry_date: value, expiry_date_precision: precision }) }))} />
                </div>
              </ProfileRecord>
            ))}
            <AddRowButton label="Add another certificate or training course" onClick={addCertification} />
          </div>
          <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => goToProfilePart({ sectionId: 'sec_additional', categoryBlock: 'training' })}>Add or review additional training details</button>
        </CardSection>

        {/* STATUS & TARGET */}
        <CardSection
          {...sectionProps('sec_status')} validationState={guidedState('sec_status')} validationMessage={guidedMessage('sec_status')}
          title="Gulf Preferences & Availability"
          helper="Your target roles, countries and current situation. Availability, passport and visa details are recorded in Personal & Contact Details below."
        >
          <button type="button" className={buttonVariants({ variant: 'ghost', size: 'sm' })} onClick={() => goToProfilePart({ sectionId: 'sec_additional', categoryBlock: 'gulf' })}>Add or review availability and preference details</button>
          <ConfirmToggle
            id="f_currently_in_gulf"
            label="I live and work in the Gulf now"
            hint="Turn on if you are in a GCC country today. It changes what your score rewards."
            checked={editor.currently_in_gulf}
            onChange={(v) => setField({ currently_in_gulf: v })}
          />
          <div className="grid gap-4">
            <Input tone="light"
              id="f_target_job_title"
              label="Job Title You’re Applying For"
              placeholder="e.g. Senior Piping Engineer"
              hint="The role you want next. Every resume you build is aimed at it."
              value={editor.target_job_title}
              onChange={(e) => setField({ target_job_title: e.target.value })}
              error={invalidFields.has('target_job_title') && requiredMissing(editor).some(item => item.key === 'target_job_title') ? 'Job Title You’re Applying For is required.' : undefined}
            />
            <Input tone="light"
              id="f_target_industry"
              label="Target industry"
              placeholder="e.g. Oil & Gas, Power, Construction"
              value={editor.target_industry}
              onChange={(e) => setField({ target_industry: e.target.value })}
              error={invalidFields.has('target_industry') && requiredMissing(editor).some(item => item.key === 'target_industry') ? 'Target industry is required.' : undefined}
            />
            <div className="flex flex-col gap-1.5">
              <FieldLabel htmlFor="f_target_country" optional>
                Target country
              </FieldLabel>
              <select
                id="f_target_country"
                className={selectClass}
                value={editor.target_country}
                onChange={(e) => setField({ target_country: e.target.value })}
              >
                <option value="" disabled>
                  Choose a country
                </option>
                {GULF_COUNTRIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <Input tone="light"
              id="f_target_company"
              label="Target company"
              optional
              placeholder="e.g. Saudi Aramco"
              value={editor.target_company}
              onChange={(e) => setField({ target_company: e.target.value })}
            />
            <Input tone="light"
              id="f_current_employer"
              label="Current employer"
              optional
              placeholder="e.g. Larsen & Toubro"
              value={editor.current_employer}
              onChange={(e) => setField({ current_employer: e.target.value })}
            />
            <Input tone="light"
              id="f_current_project"
              label="Current project"
              optional
              placeholder="e.g. Jafurah Gas Plant, Phase 2"
              value={editor.current_project}
              onChange={(e) => setField({ current_project: e.target.value })}
            />
          </div>
        </CardSection>

        <CardSection {...sectionProps('sec_projects')} title="Projects" helper="Record the project scope, your work and the employer you worked for.">
          <ProjectEditor projects={editor.projects ?? []} jobs={editor.work_experience.map(job => ({ ...job, key: job.id ?? job.key }))}
            openKey={expandedRecordKey.projects ?? null} onToggle={key => toggleRecord('projects', key)}
            onChange={(key, patch) => setField({ projects: (editor.projects ?? []).map(row => row.key === key ? { ...row, ...patch } : row) })}
            onRemove={key => setField({ projects: (editor.projects ?? []).filter(row => row.key !== key) })}
            onAdd={() => { const row = editableProject({ sort_order: 0 }); setField({ projects: [...editor.projects ?? [], row] }); toggleRecord('projects', row.key) }} />
        </CardSection>
        <CardSection {...sectionProps('sec_additional')} validationState={guidedState('sec_additional')} validationMessage={guidedMessage('sec_additional')} title="Specialist blocks & custom sections" helper="Projects, languages, awards, activities, research and professional links. Your original headings stay intact.">
          <ProfileBlockCategories reservedEntries={editor.additional_information.filter(row => isHeadlineEntry(row) || row.category_name === 'Preparation details (private)')} value={editor.additional_information.filter(row => !isHeadlineEntry(row) && row.category_name !== 'Preparation details (private)')} onChange={(rows) => setEditor(e => e && ({ ...e, additional_information: [...rows, ...e.additional_information.filter(row => isHeadlineEntry(row) || row.category_name === 'Preparation details (private)')] }))} />
        </CardSection>
  </>)

  // The editor stays mounted in this component when moving between summary,
  // one-section editing and the full editor. Only an explicit Save persists it.
  if (view === 'summary') {
    const profile = inlineSection ? savedSnapshotRef.current ?? editor : editor
    const inlineForm = Children.toArray(editorSections.props.children).find(node => isValidElement<{id?: string}>(node) && node.props.id === inlineSection)
    const beginInline = (id: string) => {
      if (submitting || loadError || id === inlineSection) return
      if (isDirty) {
        // Never make a section save implicitly include staged photo/visibility changes.
        if (!inlineSection) { document.querySelector<HTMLElement>('[data-profile-save-bar]')?.scrollIntoView({ block: 'nearest' }); return }
        if (!window.confirm('Discard your unsaved changes and edit another section?')) return
        setEditor(savedSnapshotRef.current ?? editor)
        setPhotoChange(undefined)
      }
      setSaveError(null)
      setInvalidFields(new Set())
      setGuidedSections([])
      setInlineSaved(null)
      setInlineSection(id)
      setPendingFocus({ sectionId: id })
    }
    const text = (value?: string | null) => value?.trim() ? <p className="whitespace-pre-line break-words type-body text-ink-soft">{value}</p> : undefined
    const period = (start?: string | null, end?: string | null) => [start && (end ? start : `From ${start}`), end && (start ? end : `Until ${end}`)].filter(Boolean).join(' to ')
    const records = (rows: Array<{key: string; title?: string; details: (string | null | undefined)[]; lines?: string[]}>) => {
      const populated = rows.filter(row => row.title?.trim() || row.details.some(value => value?.trim()) || row.lines?.some(value => value.trim()))
      return populated.length ? <ul className="space-y-3">{populated.map(row => <li className="min-w-0 break-words" key={row.key}>
        {row.title?.trim() ? <p className="type-label font-medium text-ink">{row.title}</p> : null}
        {row.details.filter(value => value?.trim()).map((value, index) => <p key={index} className="type-helper text-ink-muted">{value}</p>)}
        {row.lines?.filter(value => value.trim()).map((value, index) => <p key={index} className="mt-1 whitespace-pre-line type-body text-ink-soft">{value}</p>)}
      </li>)}</ul> : undefined
    }
    const skills = profile.skills.filter(row => row.name.trim())
    const projects = profile.projects ?? []
    const skillSources = profile.additional_information.filter(row => !isHeadlineEntry(row) && profileBlockForCategory(row.category_name ?? '') === 'skills' && row.value.trim())
    const sections: WorkspaceSection[] = [
      { id: 'sec_summary', title: 'About', content: text(profile.professional_summary) },
      { id: 'sec_work_experience', title: 'Experience', content: <ExperienceTimeline roles={sortedWorkRoles(profile.work_experience)} /> },
      { id: 'sec_projects', title: 'Projects', count: projects.length, content: projects.length ? <SavedProjects projects={projects} /> : undefined },
      { id: 'sec_education', title: 'Education', content: records(profile.education.map(row => ({key: row.key, title: row.degree, details: [row.institution, row.field_of_study, period(row.start_year, row.end_year)]}))) },
      { id: 'sec_certifications', title: 'Certifications', content: records(profile.certifications.map(row => ({key: row.key, title: row.name, details: [row.issuer, row.issue_date && `Issued: ${row.issue_date}`, row.expiry_date && `Expires: ${row.expiry_date}`]}))) },
      { id: 'sec_skills', title: 'Skills & keywords', count: skills.length + skillSources.length, content: skills.length || skillSources.length ? <SavedSkills skills={skills} sources={skillSources} /> : undefined },
      { id: 'sec_additional', title: 'Additional information', content: <SavedAdditionalDetails rows={profile.additional_information.filter(row => !isHeadlineEntry(row) && row.category_name !== 'Preparation details (private)' && !skillSources.includes(row))} /> },
      { id: 'sec_identity', title: 'Contact details', content: <SavedContactDetails email={profile.email} phone={profile.phone} whatsapp={profile.whatsapp} linkedin={profile.linkedin_url} /> },
      { id: 'sec_license', title: 'Professional Licences & Approvals', content: <SavedProfileFacts tone="gold" emptyHint="Add relevant registrations, approvals or driving licence details."
        facts={[
          { label: 'Professional licence', value: ({done: 'Licensed or eligible', in_progress: 'Exam or application in progress', not_started: 'Not started', not_needed: 'Not needed for my job'} as Record<string, string>)[profile.professional_licence] ?? profile.professional_licence },
          { label: 'Driving licence country', value: profile.driving_license_country },
          { label: 'Driving licence category', value: profile.driving_license_category },
        ]} /> },
      { id: 'sec_status', title: 'Job preferences', content: <SavedProfileFacts tone="teal" emptyHint="Add a target role, location or employer."
        facts={[
          { label: 'Target role', value: profile.target_job_title },
          { label: 'Target country', value: GULF_COUNTRIES.find(country => country.value === profile.target_country)?.label ?? profile.target_country },
          { label: 'Target industry', value: profile.target_industry },
          { label: 'Target employer', value: profile.target_company },
        ]} /> },
    ]
    return <main data-ui-service="profile" data-workspace-light className="studio-page studio-profile-summary profile-overview-page">
      {loadErrorBlock}
      <ProfileWorkspaceNav
        displayName={profile.full_name}
        headline={profileHeadline(profile.additional_information)?.value || sortedWorkRoles(profile.work_experience).find(row => row.role.trim())?.role || ''}
        location={profile.current_location}
        photoUrl={photoChange === null ? null : photoPreview ?? (profile.photo_url || null)}
        sections={sections}
        onOpen={beginInline}
        onEdit={() => beginInline('sec_identity')}
        activeEdit={inlineSection}
        savedSection={inlineSaved}
        inlinePanel={inlineForm ? <div data-profile-inline-editor className={cn('profile-inline-editor', profileFormStyles.profileFields)}>
          <fieldset disabled={submitting} className="min-w-0">{inlineForm}</fieldset>
          <div className="profile-inline-actions">
            <p role="status" className={cn('type-helper', saveError ? 'text-alert' : 'text-ink-muted')}>{saveError ?? (submitting ? 'Saving…' : isDirty ? 'You have unsaved changes' : '')}</p>
            <div className="flex flex-wrap justify-end gap-2">
              <Button variant="secondary" size="sm" disabled={submitting} onClick={cancelEditing}>Cancel</Button>
              <Button size="sm" busy={submitting} busyLabel="Saving…" disabled={!!loadError || !isDirty} onClick={() => saveChanges()}>Save changes</Button>
            </div>
          </div>
        </div> : undefined}
      />
      {!inlineSection ? <>
      <details className="profile-overview-photo">
        <summary className="type-label">Profile photo</summary>
        <div className="px-4 pb-4">
          {/* The picker owns crop, zoom and validation. It uploads nothing on its
              own — the existing "Save changes" action does, exactly as before. */}
          <ProfilePhotoPicker photoUrl={photoChange === null ? null : photoPreview ?? (editor.photo_url || null)} disabled={submitting || !hasSavedProfile} onSelect={setPhotoChange} />
        </div>
      </details>
      <details className="mt-4 profile-overview-visibility">
        <summary className="type-label">Resume visibility settings</summary>
        <fieldset className="min-w-0" disabled={submitting}>
          {visibilityFilled ? <CvVisibilitySettings value={editor.field_visibility} filled={visibilityFilled} onChange={setVisibility} /> : null}
        </fieldset>
      </details>
      {hasSavedProfile ? resumeUpdateSection(<Link href="/profile/import" className={buttonVariants({variant:'secondary',size:'sm'})}>Update Career Profile</Link>) : null}
      {isDirty || saveError ? saveBar : null}
      </> : null}
      <div className="profile-overview-actions">
        {hasSavedProfile ? isDirty ? <div><Button variant="secondary" size="sm" disabled>Preview resume</Button><p className="mt-1 type-helper text-ink-muted">Save changes before previewing.</p></div> : <CareerProfileResumeButton label="Preview resume" showHint={false} /> : null}
      </div>
      <div className="mt-4"><ReferralWorkspaceLink /></div>
    </main>
  }

  // ---- The full profile (view === 'details') --------------------------------
  const EditorContainer = reviewingImport ? 'div' : 'main'
  const editorContent = (
    <><EditorContainer data-ui-service="profile" data-workspace-light data-career-builder={reviewingImport || !hasSavedProfile ? "true" : undefined} data-profile-editor-workspace={!reviewingImport || undefined} className={cn(MAIN_CLASS, profileFormStyles.profileFields)}>
      {!reviewingImport ? <header className="page-gutter profile-edit-heading">
        <h1>Edit Career Profile</h1>
        <button type="button" onClick={cancelEditing} aria-label="Back to profile" className="min-h-11 rounded-ctl px-2 type-helper text-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal">Back</button>
      </header> : null}

      {loadErrorBlock}

      <fieldset disabled={submitting || importProcessing} className="min-w-0">
      {!reviewingImport && !importProcessing ? parseNotesBlock : null}

      {/* Editor body */}
      <div id="profile-editor" className="page-gutter flex scroll-mt-4 flex-col gap-2 py-3">
        {!reviewingImport ? <details className="profile-editor-jump"><summary>Jump to a section</summary>
          <nav aria-label="Career Profile blocks" className="grid gap-1 pb-3 sm:grid-cols-2">
            {PROFILE_BLOCKS.map(block => {
              const sections: Record<string, string> = { contact: 'sec_identity', summary: 'sec_summary', experience: 'sec_work_experience', education: 'sec_education', skills: 'sec_skills', training: 'sec_certifications', projects: 'sec_projects', licences: 'sec_license', gulf: 'sec_status' }
              return <button key={block.id} type="button" className="min-h-11 rounded-ctl border border-line px-3 py-2 text-left type-helper text-ink hover:border-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal" onClick={event => {
                const jump = event.currentTarget.closest('details')
                if (jump) jump.open = false
                goToProfilePart({ sectionId: sections[block.id] ?? 'sec_additional', categoryBlock: sections[block.id] ? undefined : block.id })
              }}>{block.title}</button>
            })}
          </nav>
        </details> : null}

        {editorSections}
      </div>

      {reviewingImport && !importProcessing && reviewChecks.some(check => check.status === 'optional' && check.change) ? <details className="border-b border-line bg-white px-3 py-1">
        <summary className="min-h-11 cursor-pointer type-label">Suggested wording changes</summary>
        <p className="type-helper text-ink-soft">Your original wording stays unless you edit it. These suggestions do not change your career facts.</p>
        {reviewChecks.flatMap(check => check.status === 'optional' && check.change ? [<div key={check.id} className="my-3 border-t border-line pt-3"><ImportComparison change={check.change} applied={check.value === check.change.after} compact /><Button size="sm" variant="secondary" className="mt-2" onClick={() => goToReviewField(check.field)}>Edit {check.title}</Button></div>] : [])}
      </details> : null}

      {reviewingImport && !importProcessing && reviewChecks.some(check => check.confirmable && check.status === 'attention' && check.value.trim()) && <details className="border-b border-line bg-white px-3 py-1">
        <summary className="min-h-11 cursor-pointer type-label">Verify uncertain source values</summary>
        {reviewChecks.filter(check => check.confirmable && check.status === 'attention' && check.value.trim()).map(check => {
          const invalid = reviewPlan.invalid.some(item => item.id === check.id)
          const status = invalid ? 'Correct value' : check.status === 'passed' ? 'Reviewed' : 'Needs review'
          return <div key={check.id} className="border-t border-line py-3">
            <p className="type-label">{check.title} <span className={invalid ? 'text-alert' : check.status === 'passed' ? 'text-teal' : 'text-gold-ink'}>{status}</span></p>
            {check.value && <p className="break-words type-helper">{check.value}</p>}
            <p className="type-helper text-ink-soft">{check.reason}</p>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => goToReviewField(check.field)}>Edit {check.title}</Button>
              {check.confirmable && check.status === 'attention' && check.value.trim() && <Button size="sm" onClick={() => void verifyReviewField(check.id)}>Confirm value</Button>}
            </div>
          </div>
        })}
      </details>}
      {reviewingImport ? <>
        <details className="border-b border-line bg-white px-3"><summary className="min-h-11 cursor-pointer py-3 type-label">Profile photo (optional)</summary><ProfilePhotoDraft photoUrl={photoChange === null ? null : photoPreview ?? (editor.photo_url || null)} busy={submitting} onSelect={setPhotoChange} /></details>
        <details id="profile-visibility" className="mx-3 my-4 rounded-card border border-line bg-white sm:mx-5"><summary className="min-h-11 cursor-pointer p-4 type-label font-semibold text-ink">Resume visibility</summary>{visibilityFilled ? <CvVisibilitySettings value={editor.field_visibility} filled={visibilityFilled} onChange={setVisibility} /> : null}</details>
      </> : <div className="page-gutter">
        {hasSavedProfile ? resumeUpdateSection(<Button variant="secondary" size="sm" onClick={() => { window.history.pushState(null, '', '/profile/import'); window.scrollTo({ top: 0 }) }}>Update Career Profile</Button>) : null}
        <details data-profile-editor-tools className="profile-editor-tools" open={searchParams.get('view') === 'settings' || undefined}>
          <summary>Photo and resume visibility</summary>
          <div className="px-3 pb-3">
            <details className="mt-2 border-t border-line"><summary className="min-h-11 cursor-pointer py-3 type-label">Profile photo (optional)</summary><ProfilePhotoDraft photoUrl={photoChange === null ? null : photoPreview ?? (editor.photo_url || null)} busy={submitting} onSelect={setPhotoChange} /></details>
            <details id="profile-visibility" className="border-t border-line" open={searchParams.get('view') === 'settings' || undefined}><summary className="min-h-11 cursor-pointer py-3 type-label">Resume visibility</summary>{visibilityFilled ? <CvVisibilitySettings value={editor.field_visibility} filled={visibilityFilled} onChange={setVisibility} /> : null}</details>
          </div>
        </details>
      </div>}
      </fieldset>
      {!reviewingImport ? saveBar : null}
      <div className="pb-8" />
    </EditorContainer></>
  )
  if (!reviewingImport) return editorContent
  const dateErrors = invalidEditorDates(editor)
  const missingProjectNames = (editor.projects ?? []).flatMap((project, index) => project.name.trim() ? [] : [{ field: `projects.${index}.name`, title: `Project ${index + 1} · Name` }])
  const invalidCount = new Set([...reviewPlan.invalid, ...dateErrors, ...missingProjectNames].map(issue => issue.field)).size
  const unresolved = reviewChecks.filter(check => check.status === 'attention').length + editor.work_experience.filter(row => row.start_date && row.start_date_precision === null || row.end_date && row.end_date_precision === null).length
  const source = typeof reviewSourceFile === 'string' ? <pre>{reviewSourceFile}</pre> : reviewSourceFile && reviewSourceUrl ? <div><p>{reviewSourceFile.name}</p><a href={reviewSourceUrl} target="_blank" rel="noreferrer">Open attached source</a>{reviewSourceFile.type === 'application/pdf' ? <iframe title="Attached resume source" src={reviewSourceUrl} className="mt-3 h-[65vh] w-full" /> : null}</div> : <pre>{JSON.stringify(mergeOrigin ? buildPutBody(fromDraft(mergeOrigin.draft)) : originalReviewRef.current ? buildPutBody(originalReviewRef.current) : {}, null, 2)}</pre>
  const focusInvalid = () => {
    const date = dateErrors[0]
    if (date) goToProfilePart({sectionId: date.sectionId, field: date.field})
    else if (missingProjectNames[0]) goToReviewField(missingProjectNames[0].field)
    else if (reviewPlan.invalid[0]) goToReviewField(reviewPlan.invalid[0].field)
    else guideToFirstIssue()
  }
  const issueItems = new Map<string, ReviewWorkspaceIssue>()
  for (const item of [...reviewPlan.invalid, ...orderedIssues]) {
    if (!issueItems.has(item.field)) issueItems.set(item.field, { id: item.id, field: item.field, title: item.title, reason: item.reason, required: reviewPlan.invalid.some(check => check.id === item.id), onEdit: () => goToReviewField(item.field) })
  }
  for (const date of dateErrors) {
    if (issueItems.get(date.field)?.required) continue
    const parts = date.field.split('.')
    const label = parts[0] === 'projects' ? editor.projects?.[Number(parts[1])]?.name : parts[0] === 'certifications' ? editor.certifications[Number(parts[1])]?.name : editor.work_experience[Number(parts[1])]?.role
    const fieldLabel = { start_date: 'Start date', end_date: 'End date', issue_date: 'Issue date', expiry_date: 'Expiry date' }[parts[2]] ?? 'Date'
    issueItems.set(date.field, { id: date.field, field: date.field, title: label ? `${label} · ${fieldLabel}` : fieldLabel, reason: 'Enter a valid year, month or full date, or clear the value if you don’t know it.', required: true, onEdit: () => goToReviewField(date.field) })
  }
  for (const item of missingProjectNames) {
    issueItems.set(item.field, { ...item, id: item.field, reason: 'Name this project or remove the empty entry.', required: true, onEdit: () => goToReviewField(item.field) })
  }
  const reviewIssues = [...issueItems.values()].sort((a, b) => Number(b.required) - Number(a.required))
  const reviewOrder = ['sec_identity','sec_summary','sec_work_experience','sec_education','sec_certifications','sec_skills','sec_projects','sec_additional','sec_status']
  const reviewSections = reviewOrder.map(id=>FORM_SECTIONS.find(section=>section.id===id)!).map(section => ({id: section.id, title: section.label, summary: section.id === 'sec_work_experience' ? `${editor.work_experience.length} roles` : section.id === 'sec_certifications' ? `${editor.certifications.length} certificates` : undefined, status: statusOf(section.id) === 'attention' || statusOf(section.id) === 'missing' ? 'attention' as const : statusOf(section.id) === 'optional' ? 'optional' as const : 'complete' as const}))

  return <ProfileReviewWorkspace candidateName={editor.full_name} sections={reviewSections} activeSectionId={activeReviewSection} manualEntry={manualEntry && !importReview} onSectionChange={id => goToProfilePart({sectionId: id})} unresolvedCount={unresolved} onUnresolved={focusInvalid} issues={reviewIssues} confirmed={importConfirmed} onConfirm={setImportConfirmed} busy={submitting} error={saveError ?? loadError} saveDisabled={Boolean(loadError) || invalidCount > 0 || unresolvedAmbiguities.length > 0} onSave={() => saveChanges(true)} onCancel={cancelEditing} recoveryNotice={recoveryNotice} changesSummary={<>{unresolvedAmbiguities.length ? <button type="button" className="min-h-11 underline" onClick={()=>document.getElementById('v4-proposed-updates')?.focus()}>Resolve {unresolvedAmbiguities.length} possible repeated roles</button> : null}<p>Only the details shown in this workspace will be saved. Missing and uncertain facts stay unconfirmed.</p>{invalidCount ? <button type="button" className="min-h-11 underline" onClick={focusInvalid}>Correct {invalidCount} invalid {invalidCount === 1 ? 'value' : 'values'}</button> : null}{rowNotice ? <p role="status">{rowNotice}</p> : null}{removedRowRef.current ? <button type="button" className="min-h-11 underline" onClick={() => {const removed=removedRowRef.current; if(removed)setEditor(previous=>{if(!previous)return previous;const rows=[...previous[removed.table]];if(!rows.some(row=>row.key===removed.row.key))rows.splice(Math.min(removed.index,rows.length),0,removed.row);return {...previous,[removed.table]:rows}}); removedRowRef.current=null; setRowNotice('Removal undone.')}}>Undo last removal</button> : null}<button type="button" className="min-h-11 underline" onClick={() => {if (originalReviewRef.current && window.confirm('Undo your review edits and restore the original extracted draft?')) setEditor(originalReviewRef.current)}}>Undo review edits</button></>} source={source} sourceLabel={reviewSourceFile ? reviewSourceKind === 'reference' ? 'Reference file' : 'Original resume' : manualEntry && !importReview ? 'Your starting draft' : 'Originally extracted details'} sourceNotice={reviewSourceKind === 'reference' ? 'This file could not be matched to the original source. Use it as a reference only.' : !reviewSourceFile && manualEntry && !importReview ? 'This is your starting manual draft. No resume file was used.' : !reviewSourceFile ? 'These are the originally extracted fields, not the original PDF. Reattach the original file to compare.' : 'This source is separate from your edits. It does not automatically confirm any fact.'} onSourceReattach={() => reattachSourceRef.current?.click()}>
    <input hidden ref={reattachSourceRef} type="file" accept=".pdf,.docx,.txt" onChange={async event => {const file=event.target.files?.[0]; if(!file)return; setReviewSourceFile(file); try {const bytes=new Uint8Array(await file.arrayBuffer()); const identity={digest:await digestSource(bytes),size:bytes.byteLength}; setReviewSourceKind(identifyReattachedSource(reviewSourceIdentity,identity))} catch {setReviewSourceKind('reference')} event.target.value=''}} />
    {mergePanel}
    {editorContent}
  </ProfileReviewWorkspace>
}

// No useSearchParams here, but keep a Suspense boundary out of habit so future
// query-param usage (e.g. highlight hints from onboarding) can't trip the
// next.js CSR-bailout during static generation.
export default function ProfilePage() {
  return (
    <>
      <Suspense>
        <ProfileScreen />
      </Suspense>
    </>
  )
}
