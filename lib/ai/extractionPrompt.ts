import { stripIdNumbers } from '@/lib/idNumbers'
import { gccCountryFromLocation } from '@/lib/jobMatch/gccLocation'
import { HEADLINE_CATEGORY, HEADLINE_LABEL } from '@/lib/resumeHeadline'
import type {
  CareerProfileDraft,
  DraftWorkExperience,
  DraftSkill,
  DraftCertification,
  DraftEducation,
  DraftAdditionalInformation,
  DraftProject,
} from '@/types/careerProfile'

/**
 * Resume extraction — system prompt + draft normalizer (TASK-020).
 *
 * This is EXTRACTION, not generation: the model reads the user's raw resume
 * text and returns a structured CareerProfileDraft. The prompt is written from
 * scratch (NOT the ones in reference/parse-*.reference.ts — see docs/HERMES.md
 * §7 — those target the old HireCircuit schema and the OpenAI SDK).
 *
 * Grounding analogue: extraction may use ONLY facts literally present in the
 * resume text. A field it cannot find is ABSENT (omitted), never a fabricated
 * placeholder or empty string — matching the CareerProfileDraft contract.
 */

export const EXTRACTION_SYSTEM_PROMPT = `You are a resume extraction engine for a Gulf career platform.

Read the resume text provided below and return a single JSON object. Your job is STRUCTURED EXTRACTION: copy facts from the resume into the exact schema below. You never invent, infer or guess a fact that is not literally in the text.

RULES:
1. Return ONLY valid JSON. No prose, no markdown, no code fences, no explanation.
2. Use ONLY facts present in the resume. If a field is not present, OMIT it (for optional fields) — never emit null, "", or a placeholder. Do not guess.
3. booleans (visa_transferable) must be true or false; omit if not determinable.
4. Dates: use YYYY-MM-DD where a full date is present, otherwise YYYY-MM or YYYY. NEVER invent a date.
5. passport_type is one of "ECR" or "Non-ECR" only; omit if not stated.
6. professional_summary: COPY the resume's own summary / profile / objective paragraph exactly as written — same wording, same grammatical person. Do NOT rewrite it, do NOT convert it to first person, do NOT write a new one. Omit if the resume has no summary-like paragraph.
7. skills: a flat list of named skills. Do NOT categorize or create sub-objects.
8. Every item in work_experience/skills/certifications/education/additional_information MUST carry "sort_order" — the order the item appears in the resume, starting at 1. Do NOT include "id", "profile_id" or "created_at" on any item.
9. additional_information: preserve original extra section headings as category_name (e.g. Languages, Projects, Awards, Memberships). Capture separate named items as separate entries within the category. Set level only when explicitly written (e.g. Fluent, Advanced); otherwise omit level. Keep item values verbatim. Never infer skill levels.  capture anything else the resume contains that does not fit a named field — e.g. languages, marital status, driving licence, salary expectation, expected salary, availability, projects, LinkedIn, address, hobbies, gap notes. Each entry: {"label": <short AI-suggested label, e.g. "Languages">, "value": <the text>, "sort_order": <n>}. The user can rename the label later; keep it short. Do NOT add the resume's title line / headline (the job title printed under the name) as an entry — it is not additional information.
10. work_experience: actual employment, internships, apprenticeships, freelance and self-employment only. Keep the employer separate from clients/projects; retain explicit employment type and client/project context in description. Never create employment from academic projects, training or volunteering. Preserve each job bullet as a separate string, original wording. Responsibilities not explicitly tied to a job belong in additional_information under their original heading, NEVER under a guessed job.
12. Preserve specialist facts in additional_information under original headings: projects (role, contribution, tools, client, dates and links together), languages with stated levels, licences/registrations/approvals with authority/country/status/expiry, professional memberships, volunteering, awards, research, publications, patents, presentations, non-certificated training and professional links. LinkedIn uses linkedin_url; other professional URLs use Professional Links when no original heading exists. Preserve unfamiliar useful headings too. Explicit education status and expected-completion wording belong in Education Details with the qualification name; do not turn an expected year into completed study. Never capture passport or identity numbers.
11. professional_headline: COPY the professional title explicitly printed beneath the candidate's name. Omit if absent. Never use a vacancy title or infer it from employment history.

OUTPUT SCHEMA (all five arrays must be present; use [] if none):
{
  "full_name": "string",
  "professional_headline": "string",
  "photo_url": "string",
  "nationality": "string",
  "date_of_birth": "string",
  "passport_type": "ECR" | "Non-ECR",
  "passport_validity_date": "string",
  "visa_status": "string",
  "visa_transferable": true,
  "notice_period": "string",
  "current_location": "string",
  "phone": "string",
  "whatsapp": "string",
  "email": "string",
  "linkedin_url": "string",
  "professional_summary": "string",
  "work_experience": [
    { "company": "string", "role": "string", "start_date": "string", "end_date": "string", "location": "string", "description": "string", "highlights": ["string"], "sort_order": 1 }
  ],
  "skills": [ { "name": "string", "sort_order": 1 } ],
  "certifications": [ { "name": "string", "issuer": "string", "issue_date": "string", "expiry_date": "string", "sort_order": 1 } ],
  "education": [ { "degree": "string", "institution": "string", "field_of_study": "string", "start_year": 2015, "end_year": 2019, "sort_order": 1 } ],
  "additional_information": [ { "label": "string", "value": "string", "category_name": "string", "level": null, "sort_order": 1 } ],
  "projects": [ { "name": "string", "client": "string", "main_contractor": "string", "project_role": "string", "location": "string", "industry": "string", "project_type": "string", "start_date": "string", "end_date": "string", "scope": "string", "responsibilities": "string", "technologies": ["string"], "equipment": ["string"], "achievements": ["string"], "work_experience_index": 1, "sort_order": 1 } ]
}

Every key in the parent object and every item is OPTIONAL except sort_order on items and the six arrays themselves. ANOTHER reminder: NO id, profile_id, created_at, currently_in_gulf, current_employer, current_project, target_job_title, target_industry, target_country, or target_company keys anywhere.`

// Parent keys the draft may carry (matching CareerProfileDraftFields). Everything
// else — status & target fields, DB-owned fields, any unrecognized key — is
// dropped by normalizeDraft so the model can never inject them.
const ALLOWED_PARENT_KEYS = new Set([
  'full_name',
  'photo_url',
  'nationality',
  'date_of_birth',
  'passport_type',
  'passport_validity_date',
  'visa_status',
  'visa_transferable',
  'notice_period',
  'current_location',
  'phone',
  'whatsapp',
  'email',
  'linkedin_url',
  'professional_summary',
])

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

function withSortOrder(items: unknown[], start: number): Record<string, unknown>[] {
  return (items ?? []).map((raw, i) => {
    const it = isObject(raw) ? raw : {}
    const out: Record<string, unknown> = {}
    for (const [k, v] of Object.entries(it)) {
      // Drop DB-owned and forbidden keys on child items defensively.
      if (k === 'id' || k === 'profile_id' || k === 'created_at' || k === 'updated_at') continue
      out[k] = v
    }
    out.sort_order = start + i
    return out
  })
}

/**
 * Coerce the model's raw JSON into a well-formed CareerProfileDraft:
 *  - keeps only allowed optional parent fields (drops status/target & DB-owned)
 *  - guarantees all five child arrays exist (default [])
 *  - assigns extraction-order sort_order to every child item
 *  - returns null if the payload is not an object (malformed)
 */
export function normalizeDraft(raw: unknown): CareerProfileDraft | null {
  if (!isObject(raw)) return null

  const parent: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(raw)) {
    if (ALLOWED_PARENT_KEYS.has(k)) parent[k] = v
    // Any other key — status/target, DB-owned, or unrecognized — is dropped.
  }

  const workArr = Array.isArray(raw.work_experience) ? raw.work_experience : []
  const skillsArr = Array.isArray(raw.skills) ? raw.skills : []
  const certsArr = Array.isArray(raw.certifications) ? raw.certifications : []
  const eduArr = Array.isArray(raw.education) ? raw.education : []
  const addlArr = Array.isArray(raw.additional_information) ? raw.additional_information : []
  const projectsArr = Array.isArray(raw.projects) ? raw.projects : []
  const headline = typeof raw.professional_headline === 'string' ? raw.professional_headline.trim().slice(0, 200) : ''
  const headerRows: DraftAdditionalInformation[] = headline ? [{ label: HEADLINE_LABEL, value: headline, category_name: HEADLINE_CATEGORY, show_on_resume: true, sort_order: addlArr.length + 1 }] : []
  const projects = normalizeProjects(projectsArr)

  return {
    ...(parent as unknown as CareerProfileDraft),
    // GCC country per role, read from that role's own written location
    // (2026-09-23). The model never set it, so every Gulf role reached the
    // editor with its "GCC country" empty. Same reader as Job Match
    // (lib/jobMatch/gccLocation.ts): a literal location, never an employer name.
    work_experience: (withSortOrder(workArr, 1) as DraftWorkExperience[]).map((w) =>
      w.gcc_country || typeof w.location !== 'string'
        ? w
        : { ...w, gcc_country: gccCountryFromLocation(w.location)?.country ?? undefined },
    ) as DraftWorkExperience[],
    skills: withSortOrder(skillsArr, 1) as DraftSkill[],
    certifications: withSortOrder(certsArr, 1) as DraftCertification[],
    education: withSortOrder(eduArr, 1) as DraftEducation[],
    additional_information: [...(withSortOrder(addlArr, 1) as DraftAdditionalInformation[])
      .map((a) => ({ ...a,
        category_id: undefined, category_order: undefined, category_position: undefined, show_on_resume: true,
        category_name: typeof a.category_name === 'string' ? a.category_name.trim().slice(0,80) || null : null,
        level: typeof a.level === 'string' ? stripIdNumbers('level', a.level).trim().slice(0,100) || null : null,
        value: typeof a.value === 'string' ? stripIdNumbers(a.label, a.value) : a.value }))
      .filter((a) => typeof a.value !== 'string' || a.value.trim() !== '')
      // The CV's headline is not additional information: stored here it printed
      // as an extra "Headline:" line under a CV that already carries a title.
      .filter((a) => typeof a.label !== 'string' || !HEADLINE_LABEL_PATTERN.test(a.label.trim()))
      .filter((a) => a.category_name !== HEADLINE_CATEGORY), ...headerRows],
    // Omitted entirely when the CV presented no projects — an empty array would
    // claim the reading looked and found none, which is a different statement.
    ...(projects.length ? { projects } : {}),
  }
}

const HEADLINE_LABEL_PATTERN = /^(headline|title|job title|professional title|profile title|designation|current title)$/i

/**
 * The model's projects, cleaned for review (2026-12-01, migration 083).
 *
 * NOTHING HERE GUESSES AN EMPLOYER. `work_experience_index` is passed through
 * only as a 1-based hint the model supplied; it is never turned into a
 * work_experience id, because pre-save no such id exists and inventing the
 * association is exactly what the assignment forbids. The review screen offers
 * the link and the user decides.
 *
 * A project with no name is dropped: the table requires one, and an unnamed
 * blob is not a project. Everything else is optional and simply omitted when the
 * CV did not state it — never filled with a placeholder.
 */
function normalizeProjects(items: unknown[]): DraftProject[] {
  return withSortOrder(items, 1)
    .map((raw) => {
      // `client` must never become an employer. Drop any key that would let a
      // caller smuggle one in, and keep the two scope fields strictly apart.
      const { id: _id, profile_id: _pid, created_at: _ca, work_experience_id: _wid, ...rest } = raw
      const out = rest as DraftProject
      const name = typeof out.name === 'string' ? out.name.trim().slice(0, 200) : ''
      if (!name) return null
      out.name = name
      const idx = out.work_experience_index
      if (typeof idx === 'number' && Number.isInteger(idx) && idx >= 1 && idx <= 200) out.work_experience_index = idx
      else delete out.work_experience_index
      // Preserve only what the CV wrote: an unstated list stays absent.
      for (const key of ['technologies', 'equipment', 'achievements'] as const) {
        const v = out[key]
        if (!Array.isArray(v)) delete out[key]
        else {
          const kept = v.filter((x): x is string => typeof x === 'string' && x.trim() !== '').map((x) => x.trim())
          if (kept.length) out[key] = kept
          else delete out[key]
        }
      }
      return out
    })
    .filter((p): p is DraftProject => p !== null)
    .map((p, i) => ({ ...p, sort_order: i + 1 }))
}

/**
 * The token ceiling for one extraction (2026-09-11: was 8,192).
 *
 * A ceiling, not a spend — a call is billed for what it generates, so a normal
 * CV costs exactly what it did. It was raised because the configured model
 * reasons before writing and bills that against the same budget: production
 * read the same CV at 2,246 output tokens once and 7,847 the next, and the
 * long run cut the JSON off mid-object. 16,384 is the same cap the provider's
 * own reasoning retry uses.
 */
export const EXTRACTION_MAX_TOKENS = 16384

/**
 * Extract the first JSON object from a provider text response, tolerating a
 * leading ```json fence or surrounding prose (defensive, not lenient on facts).
 */
export function extractJsonObject(text: string): unknown {
  const trimmed = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '')
  try {
    return JSON.parse(trimmed)
  } catch {
    // last resort: cut from first { to last }
    const start = trimmed.indexOf('{')
    const end = trimmed.lastIndexOf('}')
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1))
      } catch {
        return null
      }
    }
    return null
  }
}
