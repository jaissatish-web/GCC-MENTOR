# Operations and releases

Production Baseline V1.0 · source `ed06ab8c6c73b63f7be2376e4a90b1e7ab3da342`. On 27 November 2026 the production alias was Ready on deployment `dpl_EjjAjpMXeD2dB8F6EpNfTqUnCdDb` at that source.

## CI and production releases

Use a temporary branch from current main and open a pull request. `.github/workflows/ci.yml` defines the `CI / checks` gate on pull requests and pushes. It installs Node 22 dependencies, audits production dependencies, checks types and lint, runs deterministic and disposable-database suites, builds and runs Chromium verifications. Use `npm run check`, `npm run build` and the focused CI script for the affected workflow. The suite includes DOCX smoke and route cases; Chromium checks sample templates in PDF, navigation, mobile, branding, intake and wallet. Use isolated preview data for authenticated smoke tests.

After approved merge, confirm the live alias serves the expected Git SHA and production is Ready. Check public pages, private redirects and relevant signed-in journeys with authorized test access. Review Vercel runtime events and release diagnostics. Record outstanding hosted checks explicitly. Preserve a previous compatible Ready production deployment and avoid removing previews with active links or operational dependencies.

## Configuration

Use [README](README.md) and `.env.example` for core names. For hosted isolated referral checks use the build guard in `scripts/verify-referral-preview-env.mjs` and `GCC_MENTOR_PREVIEW_TEST_REF` as applicable. `VOICE_INTERVIEWS_ENABLED`, `VOICE_STT_API_KEY`, `VOICE_STT_MODEL` are conditional voice settings. Optimizer/grounding, timeout, allowance and instrumentation options are defined by the environment readers and admin schema; use the current code for supported values. Configuration records and server secrets stay in their authorized service. The production retention cron in `vercel.json` invokes `/api/cron/retention` at 03:15 UTC.

In Supabase Auth, set the canonical Site URL and allow intended callback and recovery URLs. For token-hash email flows follow `app/auth/confirm/route.ts`; for callback flows use the allowlisted targets in `app/auth/callback/route.ts`. Use the applicable SMTP configuration and verify actual signup and recovery delivery. Check URL output with `scripts/check-auth-redirects.mjs`. Treat a template change and actual delivery as distinct checks.

## Migrations and recovery

Rehearse migrations and rollback with disposable data. Record the target, prior compatible deployment, applied catalogue, restore point and responsible operator before an approved production migration. See [Database](DATABASE.md) for bootstrap order. Verify function permissions, owner isolation and data compatibility before releasing dependent code. Use the existing pause/enable controls while compatible rollout is verified. Production migrations and database changes require explicit authorization.

For a regression, preserve logs, identify the affected release and pause impacted activities where necessary. Restore the last compatible Vercel deployment and keep committed additive schema where compatible. A Vercel rollback leaves database state unchanged. Reconcile only eligible expired wallet reservations, preserving settlement history. Use `node scripts/verify-referral-recovery.mjs` for the synthetic migration and restore rehearsal. A synthetic rehearsal cannot certify production backup coverage. A database restore requires explicit approval and accounting for writes since the restore point.

See [AI](AI.md) for known factual integrity and transcription limits. Keep recurring verification instructions here and detailed release evidence with the associated PR or issue.

## Career Profile — handover (2 December 2026)

Main is `88f58e9`. Open PR **#175** (`feat/projects-save`) carries the remaining
work. This section is the single authoritative record; it replaces the scattered
notes under `.audit-shots/`, which are gitignored and must not be relied on.

### Shipped and verified

| PR | Change |
|---|---|
| #166 | Honest processing stages — the frozen checklist was removed |
| #167 | Glued-label email corruption fixed (`Email: x@y.comLocation: Dubai`) |
| #168 | Migration 083 — `profile_projects` |
| #169 | At-a-glance workspace + project extraction + first consolidation |
| #170 | Ten-second extraction summary above the review editor |
| #171 | Onboarding chooser: real Heroicons replacing text glyphs |
| #172 | G-1 language split; G-2…G-5 verified as non-defects |
| #174 | Migration 084 — composite FK, index, guard fix |

**Open:** #175 — migration 085 (project persistence) and the project editor.

### What works today in production

- Onboarding chooser, paste and upload intake, processing screen
- Extraction → review → edit → save, with the ten-second summary
- `/profile` at-a-glance workspace: compact header, section cards, real counts,
  All sections / Needs review filters
- Employment expanded per record; education, certification and custom sections
  expandable; skills edited inline
- Safe re-import: a merge decision with *Add it to my profile* recommended,
  replace behind **Advanced**, nothing saved until review is confirmed

### What is NOT finished

- **`components/profile/ProjectEditor.tsx` is built and typechecks but is NOT
  mounted.** No UI renders projects. This is the next implementation step.
- **Field-level confirmation UI** — statuses exist (`SectionStatus`, the `Check`
  badges, `unresolvedFieldCount`), but there is no per-field confirm control.
- **Re-import merge behaviour is untested.** The decision screen works; whether
  the merge detects duplicate employment correctly and preserves confirmed values
  has not been verified.
- **Consolidation is partial.** `ImportReviewCard`, `ResumeAcceptanceReview` and
  three probe scripts were removed and their coverage preserved in
  `verify-review-plan.ts`. The 3,500-line `app/profile/page.tsx` has not been
  decomposed.

### Next step for a receiving agent

Mount `ProjectEditor` in the review workspace:

1. Add `projects` to the editor state in `app/profile/page.tsx` alongside the
   other `Editable*` lists (see `EditableAdditional` at ~line 184 for the shape).
2. Render it inside the review workspace under a `CardSection`, passing
   `jobs={editor.work_experience.map(...)}` for the employment association.
3. Add `projects` to `buildPutBody` so `PUT /api/profile` sends the collection.
   **Omit the key entirely when empty** — an absent key leaves existing rows
   alone, an empty array deletes them. Both behaviours are asserted in
   `scripts/db/verify-project-save.mjs`.
4. Add `['projects','profile_projects']` to `childKeys` in
   `app/api/profile/route.ts` (~line 468).

### Migrations 083, 084, 085 — NOT APPLIED anywhere

No privileged access has ever been available, so none have run. All three are
additive, idempotent and guarded: **085 is a no-op without 083**, and 084's
trigger installation is a no-op without `profile_projects`. Safe to deploy the
code before the schema.

Apply in order, inside one transaction:

```
BEGIN;
  supabase/migrations/083_profile_projects.sql
  supabase/migrations/084_profile_projects_integrity.sql
  supabase/migrations/085_atomic_save_projects.sql   -- generated
COMMIT;
```

**085 is generated** by `node scripts/db/build-085.mjs` from 073's real
`save_career_profile`. Do not hand-edit its function body. Regenerate after any
change to 073. Three attempts to patch the live function at runtime failed —
the worst silently dropped the optimistic-concurrency check — which is why it is
generated instead.

Take a restore point first. `DROP TABLE public.profile_projects` is safe **only
while it holds no rows**; afterwards export with
`COPY (SELECT * FROM public.profile_projects) TO STDOUT WITH (FORMAT csv, HEADER)`.

There is **no** `public.schema_migrations` table, deliberately — Supabase tracks
history in `supabase_migrations.schema_migrations`.

### Database verification

Six suites, 68+ assertions, all run in CI. Each builds the real migration chain
in a disposable in-process Postgres.

| Suite | Guards |
|---|---|
| `scripts/db/verify-085-signature.mjs` | 085 installs six collections from 073's body; re-running does not duplicate; the guard keys on the list entry, not a substring |
| `scripts/db/verify-migration-guards.mjs` | 084 and 085 are no-ops without 083, and still do their work with it |
| `scripts/db/verify-project-save.mjs` | create, update, delete-by-absence, and that a payload **without** a projects key preserves rows |
| `scripts/db/verify-083-gaps.mjs` | cross-profile, cross-user and invalid-UPDATE rejection; over-restriction guard |
| `scripts/verify-profile-projects-db.mjs` | RLS, owner isolation, anon refusal, date precision |
| `scripts/verify-language-rule.ts` | the language split is bounded to language lists |

### Known blockers

| Blocker | Detail |
|---|---|
| Migration application | Needs Supabase dashboard access or a service-role key. The key has deliberately never been placed on a developer machine. |
| 104-CV benchmark | `RATE_LIMIT_EXTRACTIONS_PER_DAY=5`; the benchmark needs 104. Raising it was prohibited. **No accuracy percentage is claimed.** |

### Facts worth not re-deriving

- The pipeline sends `EXTRACTION_PROMPT_V2` (`lib/resumeParse/prompt.ts`).
  `EXTRACTION_SYSTEM_PROMPT` in `lib/ai/extractionPrompt.ts` is **never sent** —
  editing it changes nothing.
- `save_career_profile(p_profile, p_children, p_expected_updated_at)` takes **no
  profile-id argument**; the caller comes from `auth.uid()`, so there is no id
  to forge.
- Extraction runs **once** per upload or paste. `PUT /api/profile` makes no model
  call. An earlier "duplicate extraction" report was my own test comparing two
  separate journeys.
- `app/ui-system.css` line 970 sets `.app-type .type-helper { color: … !important }`.
  It beats `text-white` and `!text-white`; use `type-caption` where the colour
  must be controlled.
- The `/api/*` 402 is GCC Mentor's own credit gate for Optimize, Cover Letter,
  Interview Q&A and Mock Interview. It does **not** guard `/api/parse/*`.
- Content fields are `full_name`, `phone`, `email`, `currently_in_gulf` NOT NULL
  on `career_profiles`; a fresh insert must supply them all.
- A grid or flex item defaults to `min-width: auto` and will not shrink: every
  ancestor of a `truncate` needs `min-w-0`, or cards overflow narrow viewports.
- Apply source edits with a tool that preserves encoding. `Set-Content` once
  rewrote 90 em-dashes in `app/profile/page.tsx` into mojibake; the diff grew
  from 27 to 271 lines and CI failed.
