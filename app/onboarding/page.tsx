'use client'

import { PageSkeleton } from '@/components/ui/Skeleton'
import { useRouter } from 'next/navigation'
import { useEffect } from 'react'
import {
  CAREER_PROFILE_DRAFT_KEY,
  CLAIMED_READINESS_RESULT_KEY,
  CLAIMED_RESUME_TEXT_KEY,
  CLAIMED_SCAN_RESULT_KEY,
} from '@/lib/onboardingDraft'
import { readHandoff, clearHandoff } from '@/lib/gulfReadiness/handoff'

/** Preserve guest session handoffs without adding a separate intake screen. */
export default function OnboardingPage() {
  const router = useRouter()
  useEffect(() => {
    let cancelled = false

    // The new free funnel (the arithmetic Gulf Readiness Scorecard) hands off
    // through sessionStorage, not the older server-side anonymous session. If that
    // handoff is present, the visitor already gave us their resume for the score.
    //
    // ONE FREE EXTRACTION AT SIGNUP, FOR EVERYONE (founder decision 2026-08-18,
    // Option B). Rather than make a free user retype what we can already read, we
    // run the LLM extraction once, free, and auto-fill their Career Profile — the
    // "wow" moment right after signup. The paywall moved off extraction and onto
    // the AI optimization, the ATS/Job Readiness score and the cover letter. So the
    // handoff routes straight into the same extraction screen the older claim used,
    // and the answers travel so the profile's live readiness knows the scenario.
    const handoff = readHandoff()
    if (handoff && handoff.resumeText.trim().length >= 50) {
      window.sessionStorage.setItem(CLAIMED_RESUME_TEXT_KEY, handoff.resumeText)
      window.sessionStorage.setItem('gulf_readiness_answers', JSON.stringify(handoff.answers))
      // Carry the computed result so /onboarding/report can reveal it in full —
      // the "unlock the full report" the signup gate promised. Shown first,
      // instantly (no AI call), before the ~20s profile extraction the CTA runs.
      window.sessionStorage.setItem(CLAIMED_READINESS_RESULT_KEY, JSON.stringify(handoff.result))
      clearHandoff()
      router.replace('/onboarding/report')
      return
    }

    fetch('/api/anonymous-session/claim', { method: 'POST', cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        // Carry the pre-signup score along in either branch below, if there was
        // one. Whoever builds the "welcome back" display (TASK-070) reads and
        // clears this.
        const carryScore = () => {
          if (data?.atsScore) {
            window.sessionStorage.setItem(
              CLAIMED_SCAN_RESULT_KEY,
              JSON.stringify({ atsScore: data.atsScore, jobDescription: data.jobDescription ?? null }),
            )
          }
        }

        if (data?.draft) {
          window.sessionStorage.setItem(CAREER_PROFILE_DRAFT_KEY, JSON.stringify(data.draft))
          carryScore()
          router.replace('/profile/review')
          return
        }

        // No draft, but we still hold the resume text they scanned — since
        // TASK-109 that is the normal case, not an edge one. Extract it now
        // rather than making them upload the same file a second time.
        if (typeof data?.resumeText === 'string' && data.resumeText.trim().length >= 50) {
          window.sessionStorage.setItem(CLAIMED_RESUME_TEXT_KEY, data.resumeText)
          carryScore()
          router.replace('/onboarding/extracting?path=claimed')
          return
        }

        // No resume handoff and no claimable session: this visitor has nothing
        // for us to carry, so the chooser below is the honest screen. It used to
        // redirect to /dashboard here, which meant a returning user with nothing
        // in flight could never see — or use — the three entry points this page
        // exists to offer, including "Start from scratch".
        router.replace('/profile/import')
      })
      .catch(() => {
        // The claim lookup failed (offline, or the endpoint is down). That is
        // not a reason to hide the chooser: the user can still upload, paste or
        // start from scratch, and each of those runs its own request.
        if (!cancelled) router.replace('/profile/import')
      })
    return () => {
      cancelled = true
    }
  }, [router])

  return <main className="flex min-h-dvh items-center justify-center bg-canvas"><PageSkeleton label="Opening Career Profile" /></main>
}
