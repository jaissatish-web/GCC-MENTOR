/**
 * G-1: languages must be separate entries, not one comma-joined value.
 *
 * WHY THIS FILE EXISTS. A saved profile read
 *   label='Languages' value='English (professional), Hindi (native)'
 * and the report was that the extraction "merged" two records.
 *
 * Investigating against the CV settled it: the source writes ONE line —
 *   Languages: English (professional), Hindi (native)
 * — so nothing was lost. But the joined form is still the worse shape: a Gulf
 * recruiter reads each language on its own, and a single string cannot carry a
 * proficiency per language.
 *
 * So the fix is a PROMPT contract, not a parser rewrite. This test asserts the
 * contract is present in the prompt that is actually sent, and that the rule is
 * bounded — because a general comma-splitter would destroy prose like
 * "commissioning, loop checking and calibration".
 *
 * The prompt that matters is EXTRACTION_PROMPT_V2 in lib/resumeParse/prompt.ts,
 * which pipeline.ts passes as `system`. lib/ai/extractionPrompt.ts holds a
 * second prompt that is NOT sent; asserting against the wrong one is exactly the
 * mistake this file now prevents.
 */
import './resolve-paths'
import assert from 'node:assert/strict'
import { EXTRACTION_PROMPT_V2 } from '../lib/resumeParse/prompt'
import { EXTRACTION_SYSTEM_PROMPT } from '../lib/ai/extractionPrompt'

let failures = 0
const check = (name: string, cond: boolean) => {
  if (cond) console.log(`  PASS  ${name}`)
  else { console.error(`  FAIL  ${name}`); failures++ }
}

// The rule must be in the ACTIVE prompt.
check('active prompt lists languages as one entry per language',
  /ONE ENTRY PER LANGUAGE/i.test(EXTRACTION_PROMPT_V2))
check('active prompt says each language keeps its own proficiency',
  /level/i.test(EXTRACTION_PROMPT_V2) && /proficiency/i.test(EXTRACTION_PROMPT_V2))
check('active prompt gives the English/Hindi worked example',
  /English/i.test(EXTRACTION_PROMPT_V2) && /Hindi/i.test(EXTRACTION_PROMPT_V2))

// Bounded: it must NOT license general comma splitting.
check('active prompt confines the split to language lists',
  /LANGUAGE LISTS ONLY|applies to language lists only/i.test(EXTRACTION_PROMPT_V2))
check('active prompt forbids splitting prose',
  /never split prose/i.test(EXTRACTION_PROMPT_V2))
check('active prompt names the prose counter-example',
  /loop checking/i.test(EXTRACTION_PROMPT_V2))

// The inactive prompt must NOT carry a rule the code does not send.
// If someone later switches pipeline.ts to EXTRACTION_SYSTEM_PROMPT, this
// assertion is the signal that the language rule needs moving too.
check('the prompt that is not sent does not claim the language rule',
  !/ONE ENTRY PER LANGUAGE/i.test(EXTRACTION_SYSTEM_PROMPT))

// The rule must also protect the two facts the assignment forbids inventing.
check('active prompt says to omit level when proficiency is unstated',
  /not stated rather than guessing|Omit level/i.test(EXTRACTION_PROMPT_V2))

console.log(failures === 0
  ? '\nPASS language rule: one entry per language, proficiency preserved, split bounded to language lists, prose protected, active prompt is the one asserted'
  : `\n${failures} CHECK(S) FAILED`)
process.exit(failures === 0 ? 0 : 1)
