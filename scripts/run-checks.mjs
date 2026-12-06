/**
 * Every repeatable check in one command (audit M13, 2026-09-15).
 *
 *   npm test
 *
 * Runs the deterministic verification scripts and the disposable-database
 * security suite. Needs NO production secrets, network or database: the DB
 * suite runs on an in-process Postgres (scripts/db/supabaseStub.mjs), and the
 * AI checks use fakes. Exits non-zero if any script fails, so CI can gate on it.
 *
 * Not here, deliberately: scripts/e2e-smoke.mjs (creates an account and spends
 * real AI calls against a configured deployment), scripts/pdf-loadtest.ts and
 * scripts/verify-template-pdfs.ts (both need a local Chrome).
 */

import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(import.meta.url)
const sucrase = require.resolve('sucrase/bin/sucrase-node')

const TS_CHECKS = [
  'verify-date-precision.ts',
  'verify-pending-date-scores.ts',
  'verify-pending-score-ui.ts',
  'verify-v4-editor-dates.ts',
  'verify-v4-profile-merge.ts',
  'verify-v4-recovery.ts',
  'verify-v4-workspace.tsx',
  'verify-free-tools-foundation.ts',
  'verify-free-tools-resume.ts',
  'verify-free-tools-general.ts',
  'verify-tracker-dates.ts',
  'verify-quality-remediation.ts',
  'verify-template-catalog.ts',
  'verify-template-showcase.ts',
  'verify-visual-templates.ts',
  'verify-resume-quality.ts',
  'verify-universal-theme.ts',
  'verify-linkedin.ts',
  'verify-professional-profiles.ts',
  'verify-dashboard-ui.ts',
  'verify-home-followthrough.ts',
  'verify-career-profile-resume.ts',
  'verify-next-action.ts',
  'verify-stages.ts',
  'verify-journey-guide.ts',
  'verify-journey-experience.ts',
  'verify-profile-readiness.ts',
  'verify-career-intake.ts',
  'verify-gcc-experience.ts',
  'verify-gulf-readiness.ts',
  'verify-gulf-readiness-v2.ts',
  'verify-profile-merge.ts',
  'verify-profile-data.ts',
  'verify-profile-categories.ts',
  'verify-career-profile-blocks.ts',
  'verify-resume-parse.ts',
  'verify-import-review.ts',
  'verify-import-review-checks.ts',
  // Replaces verify-review-before-profile.ts, which rendered ResumeAcceptanceReview.
  // That component was never mounted (reference analysis: zero app usages, only the
  // test) and was removed as superseded by ProfileReviewWorkspace. The ~22 behaviour
  // assertions it carried now live here, freed of the deleted rendering vehicle.
  'verify-review-plan.ts',
  'verify-project-extraction.ts',
  'verify-language-rule.ts',
  'verify-career-diagnostic.ts',
  'verify-resume-review-recovery.ts',
  'verify-unknown-employment-status.ts',
  'verify-profile-review-navigation.ts',
  'verify-client-import.ts',
  'verify-loose-duties.ts',
  'verify-match-terms.ts',
  'verify-optimizer-v3.ts',
  'verify-optimizer-level-prompts.ts',
  'verify-optimizer-education-evidence.ts',
  'verify-optimizer-evidence-isolation.ts',
  'verify-optimizer-requirement-coverage.ts',
  'verify-optimizer-trust-matrix.ts',
  'verify-optimizer-gap-selection.ts',
  'verify-optimizer-role-guidance.ts',
  'verify-optimizer-tailoring-review.ts',
  'verify-optimizer-evidence-audit.ts',
  'verify-optimizer-application-notes.ts',
  'verify-optimizer-job-evidence-map.ts',
  'verify-optimizer-preselection.ts',
  'verify-optimizer-score-v2.ts',
  'verify-optimizer-quality-review.ts',
  'verify-resume-order.ts',
  'verify-ats-file-check.ts',
  'verify-service-outputs.ts',
  'verify-workspace-service-counts.ts',
  'verify-landing-anchors.ts',
  'verify-runtask.ts',
  'verify-safe-redirect.ts',
  'verify-photo-rehydration.ts',
  'verify-optimization-grounding.ts',
  'verify-prose-claims.ts',
  'verify-id-numbers.ts',
  'verify-skills-order.ts',
  'verify-optimizer-engine.ts',
  'verify-resume-edits.ts',
  'verify-sidebar-wrapping.ts',
  'verify-answer-grounding.ts',
  'verify-deadlines.ts',
  'verify-voice-transcription.ts',
  'verify-mock-report.ts',
  'verify-interview-progress.ts',
  'verify-resume.ts',
  'verify-engine-templates.ts',
  'verify-template-quality.ts',
  'verify-resume-style.ts',
  'docx-smoke.ts',
]

const results = []
function run(label, args) {
  const started = Date.now()
  const r = spawnSync(process.execPath, args, { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' })
  const ok = r.status === 0
  results.push({ label, ok, ms: Date.now() - started })
  const tail = (r.stdout + r.stderr).trim().split('\n').slice(-3).join('\n')
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label} (${Math.round((Date.now() - started) / 1000)}s)`)
  if (!ok) console.log(tail.replace(/^/gm, '      '))
}

for (const script of TS_CHECKS) run(script, [sucrase, join('scripts', script)])
for (const script of ['verify-profile-date-persistence.mjs','verify-profile-date-api.mjs','verify-profile-review-source.mjs']) run(script, [join(root,'scripts',script)])
run('verify-career-profile-services.mjs', [join(root, 'scripts', 'verify-career-profile-services.mjs')])
run('verify-mobile-weight.mjs', [join(root, 'scripts', 'verify-mobile-weight.mjs')])
run('verify-optimizer-interactive-route.mjs', [join(root, 'scripts', 'verify-optimizer-interactive-route.mjs')])
run('verify-resume-export-api.mjs', [join(root, 'scripts', 'verify-resume-export-api.mjs')])
run('verify-linkedin-api.mjs', [join(root, 'scripts', 'verify-linkedin-api.mjs')])
run('verify-naukrigulf-api.mjs', [join(root, 'scripts', 'verify-naukrigulf-api.mjs')])
run('verify-naukrigulf-db.mjs', [join(root, 'scripts', 'verify-naukrigulf-db.mjs')])
run('verify-linkedin-db.mjs', [join(root, 'scripts', 'verify-linkedin-db.mjs')])
run('verify-profile-photo-api.mjs', [join(root, 'scripts', 'verify-profile-photo-api.mjs')])
run('verify-career-profile-resume-api.mjs', [join('scripts', 'verify-career-profile-resume-api.mjs')])
run('verify-career-intake-api.mjs', [join('scripts', 'verify-career-intake-api.mjs')])
run('verify-personal-usage.mjs', [join('scripts', 'verify-personal-usage.mjs')])
run('verify-recreation-limit.mjs', [join('scripts', 'verify-recreation-limit.mjs')])
run('verify-incomplete-profile-save.mjs', [join('scripts', 'verify-incomplete-profile-save.mjs')])
run('verify-import-review-api.mjs', [join('scripts', 'verify-import-review-api.mjs')])
run('verify-import-review-db.mjs', [join('scripts', 'verify-import-review-db.mjs')])
run('verify-db-security.mjs', [join('scripts', 'verify-db-security.mjs')])
for (const script of ['verify-referral-foundation.mjs', 'verify-credit-wallet.mjs', 'verify-monetization-integration.mjs', 'verify-referral-recovery.mjs', 'verify-referral-preview-env.test.mjs']) run(script, [join('scripts', script)])
run('verify-premium-request-retry.mjs', [join('scripts', 'verify-premium-request-retry.mjs')])
run('verify-dashboard-overview.mjs', [join('scripts', 'verify-dashboard-overview.mjs')])
run('verify-profile-categories-db.mjs', [join(root, 'scripts', 'verify-profile-categories-db.mjs')])
run('verify-profile-projects-db.mjs', [join(root, 'scripts', 'verify-profile-projects-db.mjs')])
// Migration 084 closes integrity gaps found on review of 083: a project could
// point at ANOTHER profile's employment record, no index existed on the
// referencing column, and the cross-user / invalid-UPDATE paths were untested.
run('verify-083-gaps.mjs', [join(root, 'scripts', 'db', 'verify-083-gaps.mjs')])
// Proves project persistence end to end through save_career_profile: create,
// update in place, delete-by-absence, sibling collections unaffected, and a
// cross-profile link refused at save time rather than only at the UI.
run('verify-project-save.mjs', [join(root, 'scripts', 'db', 'verify-project-save.mjs')])
// Proves 084/085 degrade to no-ops without 083 rather than half-applying,
// AND that they still do their work when 083 is present.
run('verify-migration-guards.mjs', [join(root, 'scripts', 'db', 'verify-migration-guards.mjs')])
// Proves 085 installs a six-collection save_career_profile built from 073's real
// definition, that re-running does not duplicate the collection, and that the
// guard keys on the list entry rather than a bare substring.
run('verify-085-signature.mjs', [join(root, 'scripts', 'db', 'verify-085-signature.mjs')])
run('verify-voice-db.mjs', [join('scripts', 'verify-voice-db.mjs')])
run('verify-voice-retention.mjs', [join('scripts', 'verify-voice-retention.mjs')])
run('verify-voice-audio-lifecycle.ts', [sucrase, join('scripts', 'verify-voice-audio-lifecycle.ts')])
run('verify-interview-history-db.mjs', [join('scripts', 'verify-interview-history-db.mjs')])
run('verify-interview-progress-api.mjs', [join('scripts', 'verify-interview-progress-api.mjs')])

run('verify-legal-policies.mjs', [join(root, 'scripts', 'verify-legal-policies.mjs')])

run('verify-typography-source.mjs', [join(root, 'scripts', 'verify-typography-source.mjs')])

// Deterministic half of the resume reader against the generated CV benchmark.
// Needs no model and no key: it reads every fixture, checks the refusals, proves
// date precision survives, and checks the pattern pre-pass over all 104 CVs.
// scripts/resume-lab/generate-fixtures.mjs is seeded, so a missing fixture set is
// regenerated identically rather than skipped — a silent skip here would let the
// glued-label email regression (077-081) come back unnoticed.
if (!existsSync(join(root, 'tmp', 'parser-lab', 'fixtures', 'manifest.json'))) {
  console.log('     (generating the synthetic CV benchmark — seeded, no model calls)')
  run('resume-lab fixtures', [join(root, 'scripts', 'resume-lab', 'generate-fixtures.mjs')])
}
run('resume-lab deterministic reader', [sucrase, join('scripts', 'resume-lab', 'deterministic.ts')])

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed`)
process.exit(failed.length === 0 ? 0 : 1)
