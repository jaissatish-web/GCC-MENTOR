import { normalizeCareerDate } from './resumeParse/dates'
import { encodePrecisionDate, inferDatePrecision, readPrecisionDate, type DatePrecision } from './profileDatePrecision'

/** Untagged fresh input may infer precision; explicit null is retained legacy uncertainty. */
export function editorDateFact(value: unknown, precision?: DatePrecision | null): { value: string; precision: DatePrecision | null } {
  const text = typeof value === 'string' ? value : ''
  return { value: precision === null ? text : (readPrecisionDate(text, precision) ?? ''), precision: precision === undefined ? inferDatePrecision(text) : precision }
}
export function editorDatePayload(field: string, value: string, precision?: DatePrecision | null): Record<string, unknown> {
  const possible = !inferDatePrecision(value) && precision == null ? normalizeCareerDate(value) : null
  if (possible) return { [field]: possible, [`${field}_precision`]: inferDatePrecision(possible) }
  return { [field]: value.trim() || null, [`${field}_precision`]: value.trim() ? (precision === undefined ? inferDatePrecision(value) : precision) : null }
}
export function editorDateInvalid(value: string, precision?: DatePrecision | null): boolean {
  if (!value.trim() || (!inferDatePrecision(value) && precision == null && normalizeCareerDate(value))) return false
  try { encodePrecisionDate(value, precision); return false } catch { return true }
}

/** Recover pre-fix drafts without silently changing saved/legacy dates. */
export function importedEditorDateFact(value: unknown, precision?: DatePrecision | null) {
  const normalized = normalizeCareerDate(value)
  if (normalized && (precision == null || !inferDatePrecision(value))) return editorDateFact(normalized)
  try { return editorDateFact(value, precision) } catch {
    return { value: typeof value === 'string' ? value : '', precision: null }
  }
}
