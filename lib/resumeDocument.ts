import { projectOutput } from '@/lib/projectOutput'
import { readPrecisionDate, type DatePrecision } from '@/lib/profileDatePrecision'
import { employmentEndLabel } from '@/lib/employmentStatus'
import { stripIdNumbers } from '@/lib/idNumbers'
import { isHeadlineEntry, resolveProfileHeadline } from '@/lib/resumeHeadline'
import { sortCertificationsNewestFirst, sortEducationNewestFirst, sortExperienceNewestFirst } from '@/lib/resumeOrder'
import type {
  CareerProfileFull,
  FieldVisibility,
  ProfileAdditionalInformation,
  ProfileCertification,
  ProfileEducation,
  ProfileSkill,
  ProfileWorkExperience,
} from '@/types/careerProfile'
import type { OptimizedContent } from '@/types/package'

/**
 * buildResumeDocument — the SINGLE derivation of what a resume says, shared by
 * every renderer (TASK-032).
 *
 * Placing this logic in one place is the whole point: "same data, different
 * format, not a second content pipeline." The PDF renderer (GulfPremium → HTML
 * → Puppeteer) and the DOCX renderer both consume this exact same pure, plain,
 * render-agnostic structure, so a fix to, say, the visa/transferability folding
 * or the skills relevance ordering lands in BOTH formats at once and can never
 * silently drift.
 *
 * This returns a plain data object — no JSX, no styling. Every string is already
 * filtered by visibility, ordered, and joined exactly as the document will print
 * it (including the " · " separators and " — Present" ranges), so a renderer
 * cannot re-derive anything.
 *
 * The derivation is ported VERBATIM from components/templates/GulfPremium.tsx
 * (approved, TASK-031), including its hard-won edge cases:
 *   - visa folding: a visa_status that already mentions "transferab" must NOT
 *     also gain a separate "(transferable)" suffix
 *   - joinParts serves as the dangling-separator guard on every joined line
 *   - bullets precedence: user_edited_bullets ?? generated_bullets ??
 *     entry.highlights
 *   - skills_order relevance ordering with omitted skills appended in the
 *     user's own order so none can vanish
 *   - formatMonthYear/dateRange "Present" handling for a null end date
 *   - every visible(fv, key) visibility decision
 */

/** Hidden only when explicitly false — an absent key means visible. */
export function visible(
  fv: Partial<FieldVisibility> | null | undefined,
  key: keyof FieldVisibility
): boolean {
  return fv?.[key] !== false
}

/** Join non-empty parts with a separator. Prevents dangling separators. */
export function joinParts(
  parts: Array<string | null | undefined | false>,
  sep = ' · '
): string {
  return parts.filter((p): p is string => typeof p === 'string' && p.trim() !== '').join(sep)
}

/** "2019-03-01" -> "Mar 2019". Falls back to the raw value if unparseable. */
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function formatMonthYear(d: string | null | undefined): string {
  if (!d) return ''
  const m = /^(\d{4})-(\d{2})/.exec(d)
  if (!m) return d
  return `${MONTHS[Number(m[2]) - 1] ?? ''} ${m[1]}`.trim()
}

function dateRange(start: string | null | undefined, end: string | null | undefined, endUnconfirmed = false, startPrecision?: DatePrecision | null, endPrecision?: DatePrecision | null): string {
  const label = (value: string, precision?: DatePrecision | null) => {
    const canonical = readPrecisionDate(value, precision)
    return canonical ? formatMonthYear(canonical) + (precision === null ? ' (date precision unverified)' : '') : ''
  }
  const s = start ? label(start, startPrecision) : ''
  if (!s) return ''
  // A null end_date means "current" (docs/CAREER_PROFILE.md §3).
  return `${s} — ${employmentEndLabel({ end_date: end, end_date_unconfirmed: endUnconfirmed }, value => label(value, endPrecision))}`
}

export interface ResumeExperienceItem {
  entry: ProfileWorkExperience
  bullets: string[]
  range: string
  companyLine: string
}

export interface ResumeCertificationItem {
  entry: ProfileCertification
  display: string
}

export interface ResumeEducationItem {
  entry: ProfileEducation
  line: string
  years: string
}

export interface ResumeAdditionalItem {
  entry: ProfileAdditionalInformation
  display: string
}

/**
 * One contact fact, kept separate so a template can put an icon beside it
 * (TASK-149).
 *
 * The three `identity*` lines below are pre-JOINED strings — "+966 55 000 0000 ·
 * name@example.com" — which is exactly right for a template that prints one
 * contact line, and useless for one that wants a phone glyph next to the phone
 * and an envelope next to the email. Splitting a joined line back apart at
 * render time would mean parsing our own output, so the parts are carried
 * alongside it instead.
 *
 * ADDITIVE ONLY. Every existing field keeps its exact value, verified by
 * re-running the 32,768-permutation golden baseline after this change. Old
 * `document_snapshot` rows (migration 034) predate this field and will not have
 * it, so any template reading it must fall back to the joined lines.
 */
export interface ResumeContactItem {
  kind:
    | 'nationality'
    | 'location'
    | 'visa'
    | 'phone'
    | 'whatsapp'
    | 'email'
    | 'linkedin'
    | 'dob'
    | 'passport'
    | 'notice'
  text: string
}

export interface ResumeDocument {
  header: {
    showPhoto: boolean
    photoUrl: string | null
    displayName: string
    targetJobTitle: string
    /** A user cleared/edited the headline; legacy repair must not restore it. */
    headlineEdited?: boolean
    hasAnyIdentity: boolean
    identityPrimary: string
    identityContact: string
    identityGulf: string
    hasHeaderText: boolean
    /** Same facts as the three identity lines, unjoined. Absent on pre-TASK-149 snapshots. */
    contactItems?: ResumeContactItem[]
  }
  summary: string
  experience: ResumeExperienceItem[]
  skills: ProfileSkill[]
  certifications: ResumeCertificationItem[]
  education: ResumeEducationItem[]
  additional: ResumeAdditionalItem[]
}

export interface ResumeDocumentInput {
  profile: CareerProfileFull
  optimizedContent: OptimizedContent
  /** Relevance-ordered skill ids for this target (packages.skills_order). */
  skillsOrder?: string[]
  /** The package's visibility snapshot. Omitted => every field shown. */
  fieldVisibility?: Partial<FieldVisibility> | null
  /**
   * The APPLICATION's target job title, i.e. packages.target_job_title.
   *
   * Added 2026-09-16. The header used profile.target_job_title, which is a
   * Career Profile field the optimize flow never writes — the per-application
   * title lives on the package row. Every delivered resume therefore rendered
   * an empty headline: verified on production, where two packages held a real
   * target title, the profile held null, and both snapshots carried
   * targetJobTitle: ''.
   *
   * Optional on purpose. Non-package resumes (/api/resume/pdf, the sample
   * document) have no package and correctly keep the profile value.
   */
  targetJobTitle?: string | null
}

/** "UAE Driving Licence (Light vehicle)" when the profile says the user holds one, else null. */
export function drivingLicenceLine(profile: Pick<CareerProfileFull, 'has_driving_license' | 'driving_license_country' | 'driving_license_category'>): string | null {
  if (profile.has_driving_license !== true) return null
  const country = profile.driving_license_country?.trim()
  const category = profile.driving_license_category?.trim()
  return `${country ? `${country} ` : ''}Driving Licence${category ? ` (${category})` : ''}`
}

export function buildResumeDocument({
  profile,
  optimizedContent,
  skillsOrder,
  fieldVisibility,
  targetJobTitle,
}: ResumeDocumentInput): ResumeDocument {
  const fv = fieldVisibility

  // ---- Header -------------------------------------------------------------
  const showPhoto = visible(fv, 'photo') && Boolean(profile.photo_url)
  const showName = visible(fv, 'full_name')
  const displayName = showName ? profile.full_name : ''

  const showVisaStatus = visible(fv, 'visa_status') && Boolean(profile.visa_status)
  const showTransferable =
    visible(fv, 'visa_transferable') &&
    profile.visa_transferable !== null &&
    profile.visa_transferable !== undefined
  const statusMentionsTransfer = /transferab/i.test(profile.visa_status ?? '')

  let visaItem: string | null = null
  if (showVisaStatus) {
    visaItem =
      showTransferable && !statusMentionsTransfer
        ? `${profile.visa_status} (${profile.visa_transferable ? 'transferable' : 'not transferable'})`
        : profile.visa_status
  } else if (showTransferable) {
    visaItem = profile.visa_transferable ? 'Transferable visa' : 'Visa not transferable'
  }

  // Identity line 1: nationality · location · visa (+ transferability).
  const identityPrimary = joinParts([
    visible(fv, 'nationality') && profile.nationality,
    visible(fv, 'current_location') && profile.current_location,
    visaItem,
  ])
  // Identity line 2: contact
  const identityContact = joinParts([
    visible(fv, 'phone') && profile.phone,
    visible(fv, 'whatsapp') && profile.whatsapp && `WhatsApp ${profile.whatsapp}`,
    visible(fv, 'email') && profile.email,
    visible(fv, 'linkedin_url') && profile.linkedin_url,
  ])
  // Identity line 3: the Gulf-specific readiness fields
  const identityGulf = joinParts([
    visible(fv, 'date_of_birth') && profile.date_of_birth && `DOB ${profile.date_of_birth}`,
    visible(fv, 'passport_type') && profile.passport_type && `Passport ${profile.passport_type}`,
    visible(fv, 'passport_validity') &&
      profile.passport_validity_date &&
      // Month/year, like every other date on the CV. A raw ISO string reads as
      // a bug, and the day is padding from lib/partialDates.ts whenever the
      // source only stated a month — never something the user actually typed.
      `Passport valid to ${formatMonthYear(profile.passport_validity_date)}`,
    visible(fv, 'notice_period') && profile.notice_period && `Notice ${profile.notice_period}`,
  ])

  // The same facts, unjoined, for templates that want an icon per item
  // (TASK-149). Built from the identical visibility-gated values above — this
  // reads no new field and makes no new decision, so it cannot disagree with the
  // joined lines.
  const contactItems: ResumeContactItem[] = [
    { kind: 'nationality' as const, text: (visible(fv, 'nationality') && profile.nationality) || '' },
    { kind: 'location' as const, text: (visible(fv, 'current_location') && profile.current_location) || '' },
    { kind: 'visa' as const, text: visaItem ?? '' },
    { kind: 'phone' as const, text: (visible(fv, 'phone') && profile.phone) || '' },
    {
      kind: 'whatsapp' as const,
      text: visible(fv, 'whatsapp') && profile.whatsapp ? `WhatsApp ${profile.whatsapp}` : '',
    },
    { kind: 'email' as const, text: (visible(fv, 'email') && profile.email) || '' },
    { kind: 'linkedin' as const, text: (visible(fv, 'linkedin_url') && profile.linkedin_url) || '' },
    {
      kind: 'dob' as const,
      text: visible(fv, 'date_of_birth') && profile.date_of_birth ? `DOB ${profile.date_of_birth}` : '',
    },
    {
      kind: 'passport' as const,
      text: visible(fv, 'passport_type') && profile.passport_type ? `Passport ${profile.passport_type}` : '',
    },
    {
      kind: 'notice' as const,
      text: visible(fv, 'notice_period') && profile.notice_period ? `Notice ${profile.notice_period}` : '',
    },
  ].filter((i) => i.text.trim() !== '')

  const hasAnyIdentity = Boolean(identityPrimary || identityContact || identityGulf)
  const headline = targetJobTitle !== undefined && targetJobTitle !== null
    ? targetJobTitle.trim()
    : resolveProfileHeadline(profile)
  const hasHeaderText = Boolean(displayName || headline || hasAnyIdentity)

  // ---- Summary (user-edited > generated > the user's own) -----------------
  //
  // The third fallback is new (TASK-134) and was found by testing rather than
  // reading: with no optimized content — a FREE CV rendered straight from the
  // profile — this returned an empty string, so the document came out with no
  // summary at all. The user's own professional_summary is their own writing,
  // which is exactly what belongs on a CV nobody paid to have rewritten.
  //
  // It cannot affect a paid resume's wording: a generated summary always wins,
  // and this only fills the case that previously rendered blank.
  const summary =
    optimizedContent.summary?.user_edited?.trim() ||
    optimizedContent.summary?.generated?.trim() ||
    profile.professional_summary?.trim() ||
    ''

  // ---- Experience ---------------------------------------------------------
  // Fixed facts live on the profile; only the bullets come from the package.
  const blocksById = new Map(
    (optimizedContent.experience_blocks ?? []).map((b) => [b.profile_experience_id, b])
  )
  // Newest first (lib/resumeOrder.ts); the CV editor can still reorder.
  const experience: ResumeExperienceItem[] = sortExperienceNewestFirst(profile.work_experience ?? [])
    .map((entry) => {
      const block = blocksById.get(entry.id)
      const bullets =
        block?.user_edited_bullets ?? block?.generated_bullets ?? entry.highlights ?? []
      const descriptionLines = (entry.description ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
      const descriptionInBullets = descriptionLines.length > 0 && descriptionLines.every(line => bullets.some(b => b.trim() === line))
      return {
        entry: descriptionInBullets ? { ...entry, description: null } : entry,
        bullets: bullets.filter((b) => b && b.trim() !== ''),
        range: dateRange(entry.start_date, entry.end_date, entry.end_date_unconfirmed, entry.start_date_precision, entry.end_date_precision),
        companyLine: joinParts([entry.company, entry.location]),
      }
    })
  harmoniseBulletPunctuation(experience, (id) => Boolean(blocksById.get(id)?.user_edited_bullets))

  // ---- Skills -------------------------------------------------------------
  // skills_order holds relevance-ordered ids. Anything the order omits is
  // appended in the user's own order so a skill can never silently vanish.
  const skillsById = new Map((profile.skills ?? []).map((s) => [s.id, s]))
  const orderedSkills = (skillsOrder ?? [])
    .map((id) => skillsById.get(id))
    .filter((s): s is ProfileSkill => Boolean(s))
  const orderedIds = new Set(orderedSkills.map((s) => s.id))
  const remainingSkills = (profile.skills ?? [])
    .filter((s) => !orderedIds.has(s.id))
    .sort((a, b) => a.sort_order - b.sort_order)
  const skills = [...orderedSkills, ...remainingSkills]

  // ---- Certifications -----------------------------------------------------
  const certifications: ResumeCertificationItem[] = sortCertificationsNewestFirst(profile.certifications ?? [])
    .map((entry) => {
      const year = entry.issue_date ? /^(\d{4})/.exec(entry.issue_date)?.[1] : null
      const label = joinParts([entry.name, entry.issuer], ' — ')
      return { entry, display: year ? `${label} (${year})` : label }
    })

  // The driving licence from the Gulf paperwork questions: a standard Gulf CV
  // line many adverts require, listed with the licences (where an ATS looks),
  // unless a certificate the user entered already names it. Added 2026-10-02 —
  // before, a licence on the profile never reached the CV.
  const licence = drivingLicenceLine(profile)
  if (licence && !certifications.some((c) => /\bdriv/i.test(c.entry.name))) {
    certifications.push({
      entry: { id: 'driving-licence', profile_id: profile.id, name: licence, issuer: null, issue_date: null, expiry_date: profile.driving_license_validity_date ?? null, sort_order: Number.MAX_SAFE_INTEGER, created_at: '' },
      display: licence,
    })
  }

  // ---- Education ----------------------------------------------------------
  const education: ResumeEducationItem[] = sortEducationNewestFirst(profile.education ?? [])
    .map((entry) => {
      // "B.E. Instrumentation & Control — Anna University"
      const qualification = joinParts([entry.degree, entry.field_of_study], ' ')
      const years =
        entry.start_year && entry.end_year
          ? `${entry.start_year}—${entry.end_year}`
          : entry.end_year
            ? String(entry.end_year)
            : entry.start_year
              ? String(entry.start_year)
              : ''
      return { entry, line: joinParts([qualification, entry.institution], ' — '), years }
    })

  // ---- Additional information and custom categories ----------------------
  const additional: ResumeAdditionalItem[] = visible(fv, 'additional_information')
    ? projectOutput(profile.additional_information ?? [], profile.projects)
        .filter(entry => !isHeadlineEntry(entry) && entry.show_on_resume !== false && Boolean(entry.label?.trim() || entry.value?.trim()))
        .slice()
        .sort((a, b) => a.sort_order - b.sort_order)
        .map((entry) => ({ entry, display: joinParts([entry.label, entry.level ? `(${stripIdNumbers('level', entry.level)})` : '', readableList(stripIdNumbers(entry.label, entry.value ?? ''))], ': ') }))
    : []

  return {
    header: {
      showPhoto,
      photoUrl: profile.photo_url,
      displayName,
      targetJobTitle: headline,
      hasAnyIdentity,
      identityPrimary,
      identityContact,
      identityGulf,
      hasHeaderText,
      contactItems,
    },
    summary,
    experience,
    skills,
    certifications,
    education,
    additional,
  }
}

/**
 * Re-apply the user's own text edits to an ALREADY-FROZEN document (TASK-145).
 *
 * THE BUG THIS CLOSES. Migration 034 froze the rendered document so that
 * editing the Career Profile could not rewrite a resume someone had already
 * paid for. But the snapshot is written exactly once, at generation, and
 * generation refuses to run twice (app/api/optimize/route.ts's idempotence
 * check). Editing the resume's TEXT — "Edit text" on /package/[id] →
 * /optimize/preview/[id] → PATCH /api/packages/[id] — updates
 * `optimized_content` and nothing else. Both renderers that matter prefer the
 * snapshot, so every edit was silently dropped from the on-screen document and
 * from the downloaded PDF while still showing as saved on the edit screen.
 *
 * WHY NOT JUST REBUILD THE WHOLE DOCUMENT. Calling buildResumeDocument again at
 * edit time would read the LIVE profile, which is precisely what migration 034
 * exists to prevent: a user who changed their job title and then fixed a typo
 * in a bullet would have the title change leak into a delivered resume. So this
 * touches ONLY the two things a user can actually edit — the summary and the
 * experience bullets — and leaves every fixed field exactly as delivered.
 *
 * FALLBACKS POINT AT THE SNAPSHOT, NOT THE PROFILE. buildResumeDocument falls
 * back to profile.professional_summary and entry.highlights; there is no
 * profile here by design, so an empty edit falls back to what the frozen
 * document already says. Clearing an edit therefore restores the delivered
 * wording rather than blanking a paid document.
 *
 * Precedence is kept identical to buildResumeDocument above — the two must
 * agree, which is why this lives beside it rather than in the route.
 */
export function applyContentEditsToDocument(
  doc: ResumeDocument,
  optimizedContent: OptimizedContent
): ResumeDocument {
  const summary =
    optimizedContent.summary?.user_edited?.trim() ||
    optimizedContent.summary?.generated?.trim() ||
    doc.summary

  const blocksById = new Map(
    (optimizedContent.experience_blocks ?? []).map((b) => [b.profile_experience_id, b])
  )

  const experience = doc.experience.map((item) => {
    const block = blocksById.get(item.entry.id)
    if (!block) return item
    const bullets = block.user_edited_bullets ?? block.generated_bullets ?? null
    if (bullets === null) return item
    const cleaned = bullets.filter((b) => b && b.trim() !== '')
    return { ...item, bullets: cleaned }
  })

  return { ...doc, summary, experience }
}


/**
 * Put a photo the user uploaded AFTER delivery onto a frozen document.
 *
 * WHY THIS IS NEEDED. `buildResumeDocument` freezes the header at generation
 * time: `showPhoto = visible(fv,'photo') && Boolean(profile.photo_url)`, and
 * `photoUrl` is whatever the profile held then. A user who builds a CV before
 * uploading a photo therefore gets `photoUrl: null, showPhoto: false` baked
 * into `document_snapshot` (migration 034) forever. Both renderers prefer the
 * snapshot, so the photo never appears afterwards - not on screen, not in the
 * PDF - however many photo-capable templates they switch between. Reported by
 * the founder on 2026-09-16 and reproduced on package
 * 834ac4d4 (`photoUrl: null`, `showPhoto: false`, with a photo uploaded and
 * `field_visibility.photo = true`).
 *
 * WHY IT IS SAFE TO CHANGE A DELIVERED DOCUMENT HERE. Migration 034 exists so
 * the WORDS of a paid resume cannot shift under the buyer. A photo is not
 * wording - it is presentation, in the same class as the template and style
 * overrides, both of which are already changeable after delivery ("Switch
 * ATS-safe and photo-led formats without retyping"). `PackageScreen` already
 * treats it that way: its `hasPhoto` check falls back to the live profile, so
 * the photo SIZE control appears for exactly the documents whose photo this
 * function restores.
 *
 * Photos are live presentation (founder decision 2026-10-08): an upload from
 * preview replaces the Career Profile photo, whose old object is deleted.
 * Prefer that new photo without rebuilding or writing the frozen wording.
 * Keep the document's visibility choice; only a previously empty photo slot
 * needs showPhoto restored. With no available live photo, keep the snapshot.
 *
 * The caller passes the photo value in whatever form its renderer needs - a
 * storage object path server-side (signed afterwards, as the PDF route does)
 * or an already-signed URL client-side - because this function does not know
 * which renderer it is feeding and must not mint URLs of its own.
 */
export function applyLivePhotoToDocument(
  doc: ResumeDocument,
  livePhoto: string | null | undefined,
  fieldVisibility: Partial<FieldVisibility> | null | undefined
): ResumeDocument {
  if (!livePhoto) return doc
  const showPhoto = visible(fieldVisibility, 'photo') && (doc.header.photoUrl ? doc.header.showPhoto : true)
  if (doc.header.photoUrl === livePhoto && doc.header.showPhoto === showPhoto) return doc
  return { ...doc, header: { ...doc.header, photoUrl: livePhoto, showPhoto } }
}

/**
 * Put the application's target job title onto a frozen document that has none.
 *
 * WHY THIS EXISTS. `buildResumeDocument` read the headline from
 * `profile.target_job_title` until 2026-09-16. The optimize flow never writes
 * that field — the per-application title lives on the package row — so every
 * `document_snapshot` written before the fix carries `targetJobTitle: ''`, and
 * both renderers prefer the snapshot. The headline is simply missing from every
 * resume already delivered. Confirmed against production, not inferred.
 *
 * Filling it at render time fixes those documents without rewriting a single
 * database row, which is the same trade `applyLivePhotoToDocument` makes for a
 * photo uploaded after delivery. Both are presentation, both are owned by the
 * application, and neither touches the words of a paid resume.
 *
 * ADDITIVE ONLY. A snapshot that already carries a headline keeps it, so a
 * later change to the package's target title cannot rewrite a document that was
 * delivered with a different one. Historical job titles are untouched: they
 * live in `experience[].entry.role`, which this never reads.
 */
export function applyTargetTitleToDocument(
  doc: ResumeDocument,
  packageTargetTitle: string | null | undefined
): ResumeDocument {
  if (doc.header.headlineEdited || (doc.header.targetJobTitle && doc.header.targetJobTitle.trim() !== '')) return doc
  const title = packageTargetTitle?.trim()
  if (!title) return doc
  return { ...doc, header: { ...doc.header, targetJobTitle: title, hasHeaderText: true } }
}

/**
 * One punctuation style per CV (2026-09-18). Rewritten bullets ended with a
 * period and bullets kept in the candidate's own words did not, side by side
 * in the same document. The majority style wins. Bullets the user edited by
 * hand are theirs and are left exactly as typed.
 */
function harmoniseBulletPunctuation(items: ResumeExperienceItem[], userEdited: (entryId: string) => boolean): void {
  const auto = items.filter((i) => !userEdited(i.entry.id))
  const all = auto.flatMap((i) => i.bullets)
  if (all.length === 0) return
  const dotted = all.filter((b) => /\.\s*$/.test(b)).length
  const useDot = dotted * 2 >= all.length
  for (const item of auto) {
    item.bullets = item.bullets.map((b) => {
      const bare = b.replace(/[\s.;,]+$/, '')
      return useDot && !/[!?)]$/.test(bare) ? `${bare}.` : bare
    })
  }
}

/**
 * Items a CV joined with check marks or line breaks ("…facility✓ 5+ years…✓")
 * read as one run-on line once printed. Separate them with semicolons.
 */
function readableList(value: string): string {
  if (!/[✓✔]|\n/.test(value)) return value
  return value
    .split(/\s*[✓✔]\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .join('; ')
}
