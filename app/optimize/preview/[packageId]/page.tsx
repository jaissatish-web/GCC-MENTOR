'use client'

import Link from 'next/link'
import { BriefcaseBusiness, FileText, Puzzle, type LucideIcon } from 'lucide-react'
import { useRouter } from 'next/navigation'
import { Suspense, use, useEffect, useMemo, useRef, useState } from 'react'
import { diffWords } from 'diff'
import { cn } from '@/lib/utils'
import { buttonVariants } from '@/components/ui/Button'
import { Alert } from '@/components/ui/Alert'
import { readMatchReport } from '@/components/optimizer/MatchResult'
import { applySuggestionsToDocument, type Suggestion } from '@/lib/optimizer/suggestions'
import { scoreDocumentFromResume, scoreResume } from '@/lib/optimizer/score'
import { ResumeFitSummary } from '@/components/optimizer/JobFitSummary'
import { JobScoreDetails, ScreeningPriorities } from '@/components/optimizer/JobScoreDetails'
import { PartBars } from '@/components/optimizer/MatchScore'
import type { ResumeDocument } from '@/lib/resumeDocument'
import type { MatchReport } from '@/lib/optimizer/types'
import type { Package } from '@/types/package'
import type { ProfileSkill } from '@/types/careerProfile'

/**
 * REVIEW YOUR OPTIMIZED CV — /optimize/preview/[packageId] (rebuilt 2026-09-17,
 * founder request). The build screen lands here.
 *
 * One page with the three parts the optimizer touches — Professional summary,
 * Skills, Work experience — every word coloured by where it came from:
 *
 *   green   reworded by the optimizer, from the candidate's own profile
 *   blue    a keyword from the job description
 *   yellow  a suggested line or skill the profile does not state (Moderate/High)
 *
 * Everything is editable in place. Yellow items start unselected, so unverified claims never inflate the
 * displayed score, and the live ATS score updates with every
 * change (same deterministic scorer as the server). Saving requires the user to
 * confirm the yellow items they kept are true. One PATCH saves it all into the
 * optimized result: the edited document, then kept suggestions confirmed (with
 * the user's wording) and the rest dismissed. The Career Profile never changes.
 */

type Draft = { keep: boolean; text: string }

function escapeRe(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** Split text into plain / job-keyword pieces. */
function keywordPieces(text: string, re: RegExp | null): Array<{ t: string; kw: boolean }> {
  if (!re || !text) return [{ t: text, kw: false }]
  const out: Array<{ t: string; kw: boolean }> = []
  let last = 0
  for (const m of text.matchAll(re)) {
    const i = m.index ?? 0
    if (i > last) out.push({ t: text.slice(last, i), kw: false })
    out.push({ t: m[0], kw: true })
    last = i + m[0].length
  }
  if (last < text.length) out.push({ t: text.slice(last), kw: false })
  return out
}

/** `added`: job terms the optimizer added inside the candidate's own lines (v3) — yellow, not blue. */
function Colored({ text, source, re, added }: { text: string; source: string | null; re: RegExp | null; added?: Set<string> }) {
  const parts = source === null ? [{ value: text, added: false }] : diffWords(source, text).filter((p) => !p.removed)
  return (
    <>
      {parts.map((p, i) =>
        keywordPieces(p.value, re).map((k, j) => (
          <span
            key={`${i}-${j}`}
            className={cn(
              p.added && 'rounded-[3px] bg-ok-soft text-ink',
              k.kw && !added?.has(k.t.toLowerCase()) && 'rounded-[3px] ui-keyword font-semibold',
              k.kw && added?.has(k.t.toLowerCase()) && 'rounded-[3px] bg-gold-soft font-semibold text-gold-ink',
            )}
          >
            {k.t}
          </span>
        )),
      )}
    </>
  )
}

function PreviewInner({ packageId }: { packageId: string }) {
  const router = useRouter()
  const [pkg, setPkg] = useState<Package | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [summary, setSummary] = useState('')
  const [skills, setSkills] = useState<ProfileSkill[]>([])
  const [roles, setRoles] = useState<Record<string, string[]>>({})
  const [drafts, setDrafts] = useState<Record<string, Draft>>({})
  const [editing, setEditing] = useState<string | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  /** Added lines that went into the CV automatically (2nd CV onwards) that the user removed here. */
  const [removedAuto, setRemovedAuto] = useState<string[]>([])
  const didInit = useRef(false)
  const saveBarRef = useRef<HTMLDivElement>(null)
  const [saveBarHeight, setSaveBarHeight] = useState(176)
  useEffect(() => {
    const el = saveBarRef.current
    if (!el) return
    const measure = () => setSaveBarHeight(el.getBoundingClientRect().height)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [pkg])

  useEffect(() => {
    if (didInit.current) return
    didInit.current = true
    fetch(`/api/packages/${encodeURIComponent(packageId)}`, { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const p = data?.package as Package | undefined
        if (!p) return setError('Could not find this resume.')
        if (!p.optimized_content) return router.replace(`/optimize/generate/${encodeURIComponent(packageId)}`)
        const doc = p.document_snapshot as ResumeDocument | null
        if (!doc) return router.replace(`/package/${encodeURIComponent(packageId)}/edit`)
        setPkg(p)
        setSummary(doc.summary ?? '')
        setSkills(doc.skills ?? [])
        setRoles(Object.fromEntries(doc.experience.map((x) => [x.entry.id, [...x.bullets]])))
        const report = readMatchReport(p.match_report)
        const pending = (report?.suggestions ?? []).filter((s) => s.status === 'pending')
        setDrafts(Object.fromEntries(pending.map((s) => [s.id, { keep: false, text: s.text }])))
      })
      .catch(() => setError('Could not load this resume. Check your connection and try again.'))
  }, [packageId, router])

  const report: MatchReport | null = pkg ? readMatchReport(pkg.match_report) : null
  const doc = (pkg?.document_snapshot as ResumeDocument | null) ?? null
  const oc = pkg?.optimized_content ?? null
  const pending: Suggestion[] = useMemo(() => (report?.suggestions ?? []).filter((s) => s.status === 'pending'), [report])

  const keywordRe = useMemo(() => {
    const terms = (report?.target.keywords ?? [])
      .flatMap((k) => [k.term, ...(k.aliases ?? [])])
      .map((t) => t.trim())
      .filter((t) => t.length >= 2)
      .sort((a, b) => b.length - a.length)
    if (terms.length === 0) return null
    return new RegExp(`(?<![A-Za-z0-9])(?:${terms.map(escapeRe).join('|')})(?![A-Za-z0-9])`, 'gi')
  }, [report])

  const addedTerms = useMemo(() => new Set((report?.added_terms ?? []).map((t) => t.toLowerCase())), [report])
  // Lines the optimizer ADDED and put straight into the CV (after the one-time
  // agreement, launch audit 2026-10-02): shown in yellow here with Remove, so
  // nothing added is ever unseen.
  const autoAdded = useMemo(
    () => new Map((report?.auto_applied ? report.suggestions ?? [] : []).filter((x) => x.status === 'confirmed' && x.block !== 'summary' && x.block !== 'skills').map((x) => [x.text.trim(), x.id])),
    [report],
  )

  const edited: ResumeDocument | null = useMemo(
    () =>
      doc
        ? {
            ...doc,
            summary,
            skills,
            experience: doc.experience.map((x) => ({ ...x, bullets: (roles[x.entry.id] ?? x.bullets).filter((b) => b.trim()) })),
          }
        : null,
    [doc, summary, skills, roles],
  )
  const kept = useMemo(
    () => pending.filter((s) => drafts[s.id]?.keep && drafts[s.id]?.text.trim()).map((s) => ({ ...s, text: drafts[s.id].text.trim() })),
    [pending, drafts],
  )
  const liveMatchScore = useMemo(() => {
    if (!edited || !report) return null
    return scoreResume(scoreDocumentFromResume(applySuggestionsToDocument(edited, confirmed ? kept : [])), report.target, report.qualifications ?? null)
  }, [edited, confirmed, kept, report])
  const liveScore = liveMatchScore?.total ?? null

  if (error) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-canvas px-3 sm:px-5">
        <Alert variant="danger">{error}</Alert>
      </main>
    )
  }
  if (!pkg || !doc || !oc || !edited) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-canvas">
        <p className="font-mono text-sm text-ink-muted type-helper">Loading your optimized resume…</p>
      </main>
    )
  }

  const before = report?.before.total ?? null
  const summarySource = (oc.summary?.source_profile_summary ?? '').trim()
  const changedRoles = oc.experience_blocks.filter(block => block.generated_bullets &&
    JSON.stringify(block.generated_bullets) !== JSON.stringify(block.source_bullets ?? []))
  const changed = [
    ...(doc.summary.trim() !== summarySource ? ['Summary'] : []),
    ...(changedRoles.length ? [`${changedRoles.length} experience ${changedRoles.length === 1 ? 'entry' : 'entries'}`] : []),
    ...(oc.skills_reordered || report?.resume_only_skills?.length ? ['Skills'] : []),
  ]
  const bySkillName = new Set(doc.skills.map((s) => s.name.toLowerCase()))
  const skillSuggestions = pending.filter((s) => s.block === 'skills')
  // Every application requires explicit confirmation of selected new claims.
  const needsConfirm = kept.length > 0

  const save = async () => {
    if (needsConfirm && !confirmed) {
      setSaveError('Tick the box to confirm the yellow items you kept are true for you.')
      return
    }
    setSaving(true)
    setSaveError(null)
    try {
      const res = await fetch(`/api/packages/${encodeURIComponent(packageId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          document: edited,
          ...(pending.length || removedAuto.length
            ? {
                suggestion_actions: [
                  ...pending.map((s) =>
                    drafts[s.id]?.keep && drafts[s.id]?.text.trim()
                      ? { id: s.id, action: 'confirm', text: drafts[s.id].text.trim() }
                      : { id: s.id, action: 'dismiss', text: null },
                  ),
                  ...removedAuto.map((sid) => ({ id: sid, action: 'dismiss', text: null })),
                ],
              }
            : {}),
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSaveError((body?.error as string) ?? 'Could not save your resume. Please try again.')
        return
      }
      router.push(`/package/${encodeURIComponent(packageId)}`)
    } catch {
      setSaveError('Network error. Could not save your resume.')
    } finally {
      setSaving(false)
    }
  }

  const setDraft = (id: string, patch: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [id]: { ...(d[id] ?? { keep: true, text: '' }), ...patch } }))

  return (
    <main data-workspace-light className="min-h-dvh bg-canvas font-redesign-sans" style={{ paddingBottom: saveBarHeight + 24 }}>
      <div className="mx-auto flex w-full max-w-[900px] flex-col gap-4 px-4 py-6 sm:px-6">
        {/* Reached from the workspace; previously the only exits were the browser button or the save bar. */}
        <Link href={`/package/${packageId}`} className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'min-h-11 w-fit')}>Back to workspace</Link>
        {/* Header */}
        <div className="flex flex-col gap-1">
          <p className="font-mono type-helper uppercase tracking-[0.14em] text-ink-muted">Review · edit · save</p>
          <h1 className="font-display type-title leading-tight text-ink">Your optimized resume</h1>
          <p className="type-helper text-ink-soft">
            For <strong className="text-ink">{pkg.target_job_title}</strong>
            {pkg.target_company ? ` · ${pkg.target_company}` : ''} · {pkg.optimization_level === 'high' ? 'Hard' : pkg.optimization_level.charAt(0).toUpperCase() + pkg.optimization_level.slice(1)} optimization.
            Tap any text to edit it. Nothing is saved until you press Save.
          </p>
        </div>

        {report?.application_notes_applied ? (
          <p role="status" className="rounded-ctl border border-teal/30 bg-teal-soft p-3 type-helper text-ink">
            {report.application_notes_applied} {report.application_notes_applied === 1 ? 'instruction applied' : 'instructions applied'} to this résumé. Your saved Career Profile was not changed.
          </p>
        ) : null}

        {report?.application_note_projects?.length ? (
          <details className="rounded-ctl border border-line bg-canvas p-3 type-helper">
            <summary className="cursor-pointer font-medium text-ink">Review updated project responsibilities</summary>
            {doc.additional.filter(item => report.application_note_projects?.includes(item.entry.id)).map(item => (
              <div key={item.entry.id} className="mt-2">
                <p className="font-medium text-ink">{item.entry.label}</p>
                <p className="whitespace-pre-wrap text-ink-soft">{item.entry.value}</p>
              </div>
            ))}
          </details>
        ) : null}

        {liveMatchScore?.v2 ? <Section title="Readiness for this job" tone="border-line" accent="text-teal" icon={FileText}>
          {report?.mode === 'target_title_only' ?
            <p className="type-helper text-ink-soft">Tailored by job title. This is general guidance, not a check against an employer’s requirements.</p> :
            <><ScreeningPriorities score={liveMatchScore} /><ResumeFitSummary score={liveMatchScore} /></>}
          <details className="rounded-ctl border border-line bg-white p-3">
            <summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">View score breakdown</summary>
            <div className="mt-2 grid gap-3">
              <p className="type-helper text-ink-soft">GCC Mentor estimate: <strong>{before ?? 'Pending'}</strong> before · <strong>{liveScore ?? 'Pending'}</strong> now</p>
              <PartBars score={liveMatchScore} compare={report?.before} /><JobScoreDetails score={liveMatchScore} before={report?.before} />
            </div>
          </details>
        </Section> : null}

        <div className="rounded-card border border-line bg-white p-3 type-helper text-ink">
          <p className="font-semibold">What changed</p>
          <p className="mt-1 text-ink-soft">{changed.length ? changed.join(' · ') : 'Original wording kept. No rewrite to review.'}</p>
          <p className="mt-1 text-ink-soft">Compare with the original below. Unconfirmed additions stay out.</p>
        </div>
        {report?.decision_outcomes?.length ? <details className="rounded-ctl border border-line bg-white px-3 pb-1 text-ink">
          <summary className="min-h-11 cursor-pointer py-2 type-helper font-semibold">What happened to your selections</summary>
          <ul className="space-y-2 pb-3 type-helper text-ink-soft">
            {report.decision_outcomes.map((decision, index) => <li key={index} className="break-words">
              <strong className="text-ink">{decision.term}</strong>{decision.role ? ` · ${decision.role}` : ' · Skills'}: {decision.status === 'included' ? 'Included in the generated draft' : 'No new line added. Include it only if you can substantiate it.'}
            </li>)}
          </ul>
        </details> : null}
        <details className="rounded-ctl border border-line bg-white px-3 type-helper text-ink-soft">
          <summary className="min-h-11 cursor-pointer py-2 font-semibold text-ink">What the highlights mean</summary>
          <p className="pb-2">Green: reworded from your profile. Blue: job wording. Yellow: an additional duty with its approval label.</p>
        </details>

        {report?.requirement_scope_review?.length ? (
          <details className="rounded-ctl border border-line bg-white p-3">
            <summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">Check the full scope of combined requirements</summary>
            <p className="type-helper text-ink-soft">A documented component does not prove the full duty or level of responsibility.</p>
            <ul className="mt-2 list-disc space-y-1 pl-4 type-helper text-ink-soft">{report.requirement_scope_review.map((quote,i)=><li key={i} className="break-words">{quote}</li>)}</ul>
          </details>
        ) : null}

        {doc.education?.length || doc.certifications?.length ? <details className="rounded-ctl border border-line bg-white p-3">
          <summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">Qualifications included in this résumé</summary>
          <ul className="space-y-1 break-words type-helper text-ink-soft">
            {doc.education?.map(item => <li key={`education:${item.entry.id}`}>{item.line}{item.years ? ` · ${item.years}` : ''}</li>)}
            {doc.certifications?.map(item => <li key={`certification:${item.entry.id}`}>{item.display}</li>)}
          </ul>
        </details> : null}

        {/* SUMMARY */}
        <Section title="Professional summary" tone="border-sec-summary/40" accent="text-sec-summary" icon={FileText}>
          <span className="type-caption font-semibold text-ink-soft">{summary !== doc.summary ? 'Edited by you' : summary.trim() === summarySource ? 'Original wording' : 'Rewritten from your profile'}</span>
          {summarySource ? <details className="rounded-ctl border border-line bg-canvas p-3"><summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">View original summary</summary><p className="whitespace-pre-wrap type-helper leading-relaxed text-ink-soft">{summarySource}</p></details> : null}
          {editing === 'summary' ? (
            <EditBox value={summary} rows={6} onChange={setSummary} onDone={() => setEditing(null)} />
          ) : (
            <ClickToEdit onEdit={() => setEditing('summary')}>
              {summary.trim() ? (
                <p className="text-[14.5px] leading-relaxed text-ink type-helper">
                  <Colored text={summary} source={summarySource} re={keywordRe} added={addedTerms} />
                </p>
              ) : (
                <p className="type-helper text-ink-muted">No summary yet — click to write one.</p>
              )}
            </ClickToEdit>
          )}
          {pending
            .filter((s) => s.block === 'summary')
            .map((s) => (
              <SuggestedLine key={s.id} s={s} draft={drafts[s.id]} onChange={(p) => setDraft(s.id, p)} re={keywordRe} />
            ))}
        </Section>

        {/* SKILLS */}
        <Section title="Skills" tone="border-sec-skills/40" accent="text-sec-skills" icon={Puzzle}>
          <p className="type-helper text-ink-muted">{oc.skills_reordered ? 'Ordered by relevance to this job.' : 'Original skills order retained.'} Tap × to remove a skill.</p>
          <div className="flex flex-wrap gap-2">
            {skills.map((k) => {
              const isKeyword = !!keywordRe && new RegExp(keywordRe.source, 'i').test(k.name)
              return (
                <span
                  key={k.id}
                  className={cn(
                    'inline-flex min-h-11 items-center gap-0.5 rounded-full border pl-3 text-[13px]',
                    isKeyword ? 'border-line ui-keyword font-semibold' : 'border-line bg-white text-ink',
                  )}
                >
                  <span>{k.name}{report?.resume_only_skills?.some(item => item.id === k.id) ? <span className="ml-1 type-caption text-teal"> · confirmed for this resume</span> : null}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${k.name}`}
                    onClick={() => setSkills((list) => list.filter((x) => x.id !== k.id))}
                    className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-[16px] text-ink-muted hover:text-alert"
                  >
                    ×
                  </button>
                </span>
              )
            })}
          </div>
          {skillSuggestions.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-ctl border border-gold/50 bg-gold-soft/60 p-3">
              <p className="type-helper font-semibold text-ink">The job asks for these skills. Keep the ones you really have:</p>
              <div className="flex flex-wrap gap-2">
                {skillSuggestions
                  .filter((s) => !bySkillName.has(s.text.toLowerCase()))
                  .map((s) => {
                    const on = !!drafts[s.id]?.keep
                    return (
                      <button
                        key={s.id}
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        onClick={() => setDraft(s.id, { keep: !on })}
                        className={cn(
                          'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3 text-[13px]',
                          on ? 'border-gold bg-gold-soft font-semibold text-ink' : 'border-dashed border-line-strong bg-white text-ink-muted line-through',
                        )}
                      >
                        <span aria-hidden="true">{on ? '✓' : '+'}</span>
                        {s.text}
                      </button>
                    )
                  })}
              </div>
            </div>
          ) : null}
        </Section>

        {/* WORK EXPERIENCE */}
        <Section title="Work experience" tone="border-sec-experience/40" accent="text-sec-experience" icon={BriefcaseBusiness}>
          <p className="type-helper text-ink-muted">Job titles and dates stay as saved. Employer spellings change only if you explicitly correct one.</p>
          {doc.experience.map((item) => {
            const id = item.entry.id
            const block = oc.experience_blocks.find((b) => b.profile_experience_id === id)
            const source = (block?.source_bullets ?? []).join(' ')
            const bullets = roles[id] ?? item.bullets
            const lines = pending.filter((s) => s.block === id)
            const noteApplied = report?.application_note_roles?.includes(id)
            return (
              <div key={id} className="flex flex-col gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-[14.5px] font-bold text-ink type-helper">
                    {item.entry.role} <span className="font-normal text-ink-soft">· {item.companyLine}</span>
                  </p>
                  <span className="text-[12px] text-ink-muted">{item.range}</span>
                </div>
                {noteApplied ? <p className="type-helper font-medium text-teal">Your résumé instruction was applied here.</p> : block && !item.entry.description?.trim() && !(block.source_bullets ?? []).some((x) => x.trim()) ? (
                  <p className="type-helper text-ink-muted">No duties in your Career Profile for this job yet. Add what you did there for a stronger, true resume.</p>
                ) : block && !block.was_optimized ? (
                  <p className="type-helper text-ink-muted">Original wording retained for this company.</p>
                ) : null}
                {source.trim() || item.entry.description?.trim() ? <details className="rounded-ctl border border-line bg-canvas p-3"><summary className="min-h-11 cursor-pointer type-helper font-semibold text-ink">View original responsibilities</summary><p className="whitespace-pre-wrap type-helper leading-relaxed text-ink-soft">{source.trim() || item.entry.description}</p>{report?.trim_candidates?.filter(candidate => candidate.block === id).map(candidate => <p key={candidate.text} className="mt-2 type-helper leading-relaxed text-ink-soft"><strong>Optional trim:</strong> “{candidate.text}” did not match a listed requirement in this check. Keep it if it matters for this role. Nothing was removed.</p>)}</details> : null}
                {item.entry.description?.trim() ? <p className="whitespace-pre-wrap break-words type-helper leading-relaxed text-ink">{item.entry.description}</p> : null}
                {editing === id ? (
                  <EditBox
                    value={bullets.join('\n')}
                    rows={Math.max(4, bullets.length + 1)}
                    hint="One activity per line."
                    onChange={(v) => setRoles((r) => ({ ...r, [id]: v.split('\n') }))}
                    onDone={() => setEditing(null)}
                  />
                ) : (
                  <ClickToEdit onEdit={() => setEditing(id)}>
                    <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-relaxed text-ink">
                      {bullets.filter((b) => b.trim()).map((b, i) => {
                        const autoId = autoAdded.get(b.trim())
                        const fromNote = report?.application_note_bullets?.some(row=>row.block===id && row.text===b)
                        return autoId ? (
                          <li key={i} className="rounded-ctl bg-gold-soft px-2 py-1.5 marker:text-gold-ink">
                            <span className="text-ink">{b}</span>
                            <span className="mt-1 flex flex-wrap items-center gap-2 text-[12px] text-gold-ink">
                              New duty — confirmed by you
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  setRoles((r) => ({ ...r, [id]: (r[id] ?? item.bullets).filter((x) => x.trim() !== b.trim()) }))
                                  setRemovedAuto((list) => [...list, autoId])
                                }}
                                className="min-h-11 rounded-ctl border border-gold/50 bg-white px-3 font-semibold text-gold-ink"
                              >
                                Remove
                              </button>
                            </span>
                          </li>
                        ) : (
                          <li key={i}>
                            <span className="mb-0.5 block type-caption font-semibold text-ink-soft">{!item.bullets.includes(b) ? 'Edited by you' : fromNote ? 'Added from your instruction' : block?.was_optimized && !(block.source_bullets ?? []).includes(b) ? 'Rewritten from your profile' : 'Original wording'}</span>
                            <Colored text={b} source={block?.was_optimized ? source : null} re={keywordRe} added={addedTerms} />
                          </li>
                        )
                      })}
                    </ul>
                  </ClickToEdit>
                )}
                {lines.map((s) => (
                  <SuggestedLine key={s.id} s={s} draft={drafts[s.id]} onChange={(p) => setDraft(s.id, p)} re={keywordRe} />
                ))}
              </div>
            )
          })}
        </Section>

        <p className="text-center type-helper text-ink-muted">
          Want to change something else (name, education, certificates)?{' '}
          <Link href={`/package/${encodeURIComponent(packageId)}/edit`} className="font-semibold text-teal underline-offset-2 hover:underline">
            Open the full editor
          </Link>
        </p>
      </div>

      {/* Sticky save */}
      <div ref={saveBarRef} className="fixed inset-x-0 bottom-0 z-20 max-h-[45dvh] overflow-y-auto border-t border-line bg-white/95 shadow-m-2 backdrop-blur" style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}>
        <div className="mx-auto flex w-full max-w-[900px] flex-col gap-2 px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="type-helper text-ink-soft">Changes apply to this résumé only.</p>
            <button type="button" onClick={() => void save()} disabled={saving} className={buttonVariants({ variant: 'primary' })}>
              {saving ? 'Saving…' : 'Save optimized resume'}
            </button>
          </div>
          {needsConfirm ? (
            <label className="flex min-h-11 items-start gap-2 text-[12.5px] text-ink">
              <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} className="mt-0.5 size-4 accent-teal" />
              <span>
                I confirm the <strong>{kept.length} yellow item{kept.length === 1 ? '' : 's'}</strong> I kept are true for me and I can talk about them in an interview.
              </span>
            </label>
          ) : null}
          {saveError ? <p className="type-helper text-alert">{saveError}</p> : null}
        </div>
      </div>
    </main>
  )
}

function Section({ title, tone, accent, icon: Icon, children }: { title: string; tone: string; accent: string; icon: LucideIcon; children: React.ReactNode }) {
  return (
    <section className={cn('flex flex-col gap-3 rounded-card border-2 bg-white p-4 shadow-m-1 sm:p-5', tone)}>
      <h2 className={cn('flex items-center gap-2 text-[13px] font-bold uppercase tracking-[0.12em]', accent)}>
        <Icon className="size-4 shrink-0" strokeWidth={2.2} aria-hidden="true" />
        {title}
      </h2>
      {children}
    </section>
  )
}

function ClickToEdit({ onEdit, children }: { onEdit: () => void; children: React.ReactNode }) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onEdit}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onEdit()
      }}
      className="group relative cursor-text rounded-ctl border border-transparent p-2 hover:border-line hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal"
    >
      {children}
      <span className="absolute right-2 top-2 hidden rounded bg-white px-1.5 text-[11.5px] font-semibold text-teal group-hover:inline">Edit</span>
    </div>
  )
}

function EditBox({ value, rows, hint, onChange, onDone }: { value: string; rows: number; hint?: string; onChange: (v: string) => void; onDone: () => void }) {
  return (
    <div className="flex flex-col gap-2">
      <textarea autoFocus value={value} rows={rows} onChange={(e) => onChange(e.target.value)} className="field text-[14px] leading-relaxed" />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-ink-muted">{hint ?? ''}</span>
        <button type="button" onClick={onDone} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
          Done
        </button>
      </div>
    </div>
  )
}

function SuggestedLine({ s, draft, onChange, re }: { s: Suggestion; draft: Draft | undefined; onChange: (p: Partial<Draft>) => void; re: RegExp | null }) {
  const [edit, setEdit] = useState(false)
  const keep = !!draft?.keep
  const text = draft?.text ?? s.text
  return (
    <div className={cn('flex flex-col gap-2 rounded-ctl border p-3', keep ? 'border-gold bg-gold-soft' : 'border-dashed border-line-strong bg-white')}>
      <span className="type-caption font-semibold text-ink">{keep ? 'New duty — selected for this resume' : 'New suggestion — not included'}</span>
      {edit ? (
        <textarea autoFocus value={text} rows={3} onChange={(e) => onChange({ text: e.target.value })} className="field text-[14px]" />
      ) : (
        <p className={cn('text-[14px] leading-relaxed text-ink', !keep && 'text-ink-muted line-through')}>
          <Colored text={text} source={null} re={re} />
        </p>
      )}
      <span className="text-[12px] text-ink-muted">
        {keep ? `Suggested for the job requirement “${s.requirement}”. Keep it only if you really did this.` : 'Removed — this line will not be on your resume.'}
      </span>
      {/* Keep / Remove as two plain 44px buttons (launch audit: an unlabelled
          checkbox was the only way to remove a line, and easy to miss). */}
      <div className="flex flex-wrap items-center gap-2" role="group" aria-label={`Suggested line for ${s.requirement}`}>
        <button
          type="button"
          aria-pressed={keep}
          onClick={() => onChange({ keep: true })}
          className={cn('min-h-11 rounded-ctl border px-4 text-[13.5px] font-semibold', keep ? 'border-teal bg-teal text-white' : 'border-line-strong bg-white text-ink')}
        >
          {keep ? '✓ Keep' : 'Keep'}
        </button>
        <button
          type="button"
          aria-pressed={!keep}
          onClick={() => onChange({ keep: false })}
          className={cn('min-h-11 rounded-ctl border px-4 text-[13.5px] font-semibold', !keep ? 'border-alert bg-alert-soft text-alert' : 'border-line-strong bg-white text-ink')}
        >
          {!keep ? '✕ Removed' : 'Remove'}
        </button>
        <button type="button" onClick={() => setEdit((v) => !v)} className="ml-auto min-h-11 px-2 type-button font-semibold text-teal underline-offset-2 hover:underline">
          {edit ? 'Done' : 'Edit wording'}
        </button>
      </div>
    </div>
  )
}

export default function OptimizePreviewPage(props: { params: Promise<{ packageId: string }> }) {
  const { packageId } = use(props.params)
  return (
    <Suspense>
      <PreviewInner packageId={packageId} />
    </Suspense>
  )
}
