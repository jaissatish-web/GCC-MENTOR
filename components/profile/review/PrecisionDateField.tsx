'use client'

import { useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { normalizeCareerDate } from '@/lib/resumeParse/dates'
import { inferDatePrecision, readPrecisionDate, type DatePrecision } from '@/lib/profileDatePrecision'

export interface PrecisionDateFieldProps {
  id: string
  label: string
  value: string
  precision?: DatePrecision | null
  onChange: (value: string, precision: DatePrecision | null) => void
  helper?: string
  error?: string
  disabled?: boolean
  yearOnly?: boolean
}

const MONTH_LABELS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const CAREER_YEARS = Array.from({ length: 151 }, (_, index) => String(2100 - index))
const EDUCATION_YEARS = Array.from({ length: 200 }, (_, index) => String(2099 - index))

/** The date picker never pads a year or month with a guessed day. */
export function PrecisionDateField({ id, label, value, precision, onChange, helper, error, disabled, yearOnly = false }: PrecisionDateFieldProps) {
  const [picker, setPicker] = useState<{mode: DatePrecision; year: string; month: string; day: string} | null>(null)
  let displayValue = value
  if (value && precision === null) {
    try { displayValue = readPrecisionDate(value, null) ?? '' } catch { /* Retain malformed input visibly. */ }
  } else if (value && precision) {
    try { displayValue = readPrecisionDate(value, precision) ?? '' } catch { /* Retain malformed input visibly. */ }
  }
  const legacy = precision === null && inferDatePrecision(value) === 'day'
  const validPrecision = inferDatePrecision(displayValue)
  const typedCanonical = !yearOnly && !validPrecision ? normalizeCareerDate(displayValue) : null
  const invalid = error || (displayValue.trim() && (yearOnly ? validPrecision !== 'year' : !validPrecision && !typedCanonical)
    ? (yearOnly ? 'Enter a four-digit year.' : 'Enter a clear date such as Dec 2018 or use the date picker.') : undefined)
  const years = yearOnly ? EDUCATION_YEARS : CAREER_YEARS
  const pickedValue = picker?.mode === 'day' ? picker.day : picker?.mode === 'month'
    ? (picker.year && picker.month ? `${picker.year}-${picker.month}` : '') : picker?.year ?? ''
  const togglePicker = () => {
    if (picker) { setPicker(null); return }
    const current = typedCanonical ?? displayValue
    const mode = inferDatePrecision(current)
    const [year = '', month = ''] = mode ? current.split('-') : []
    setPicker({ mode: yearOnly ? 'year' : mode ?? 'month', year, month, day: mode === 'day' ? current : '' })
  }
  const hintId = `${id}-precision-help`, errorId = `${id}-precision-error`
  return <div className="flex min-w-0 flex-col gap-1.5">
    <label htmlFor={id} className="field-label">{label}</label>
    <div className="flex min-w-0 items-center gap-2">
      <input id={id} type="text" className="field min-w-0 flex-1" inputMode={yearOnly ? 'numeric' : 'text'} autoComplete="off"
        placeholder={yearOnly ? 'e.g. 2018' : 'e.g. Dec 2018'} value={displayValue} disabled={disabled}
        aria-invalid={invalid ? true : undefined} aria-describedby={`${hintId}${invalid ? ` ${errorId}` : ''}`}
        onChange={event => onChange(event.target.value, inferDatePrecision(event.target.value))}
        onBlur={() => { if (typedCanonical) onChange(typedCanonical, inferDatePrecision(typedCanonical)) }} />
      <button type="button" aria-label={`Choose ${label.toLowerCase()}${yearOnly || /date$/i.test(label) ? '' : ' date'}`}
        aria-expanded={Boolean(picker)} aria-controls={`${id}-picker`}
        className="grid h-11 w-11 shrink-0 place-items-center rounded-lg border border-line bg-white text-teal hover:bg-teal-soft focus-visible:ring-2 focus-visible:ring-teal disabled:opacity-50"
        disabled={disabled} onClick={togglePicker}><CalendarDays size={18} aria-hidden="true" /></button>
    </div>
    {picker ? <fieldset id={`${id}-picker`} disabled={disabled} className="grid min-w-0 gap-2 rounded-lg border border-line bg-white p-3">
      <legend className="field-label px-1">Choose {yearOnly ? 'a year' : 'the date you know'}</legend>
      {!yearOnly ? <label className="grid gap-1 text-sm">Date detail
        <select className="field" value={picker.mode} onChange={event => setPicker({ ...picker, mode: event.target.value as DatePrecision })}>
          <option value="year">Year only</option><option value="month">Month and year</option><option value="day">Full date</option>
        </select>
      </label> : null}
      {picker.mode === 'day' ? <label className="grid gap-1 text-sm">Full date
        <input type="date" className="field [color-scheme:light]" value={picker.day} onChange={event => { const day = event.target.value; const [year = '', month = ''] = day.split('-'); setPicker({ ...picker, day, year, month }) }} />
      </label> : <div className="grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2">
        {picker.mode === 'month' ? <label className="grid min-w-0 gap-1 text-sm">Month
          <select className="field" value={picker.month} onChange={event => setPicker({ ...picker, month: event.target.value })}>
            <option value="">Choose month</option>{MONTH_LABELS.map((name, index) => <option key={name} value={String(index + 1).padStart(2, '0')}>{name}</option>)}
          </select>
        </label> : null}
        <label className="grid min-w-0 gap-1 text-sm">Year
          <select className="field" value={picker.year} onChange={event => setPicker({ ...picker, year: event.target.value })}>
            <option value="">Choose year</option>
            {picker.year && !years.includes(picker.year) ? <option value={picker.year}>{picker.year}</option> : null}
            {years.map(year => <option key={year}>{year}</option>)}
          </select>
        </label>
      </div>}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" disabled={!pickedValue || !inferDatePrecision(pickedValue)} className="min-h-11 rounded-lg bg-teal px-3 text-sm font-semibold text-white disabled:opacity-50"
          onClick={() => { onChange(pickedValue, inferDatePrecision(pickedValue)); setPicker(null); document.getElementById(id)?.focus({ preventScroll: true }) }}>
          Use {yearOnly ? 'year' : 'date'}
        </button>
        <button type="button" className="min-h-11 rounded-lg border border-line bg-white px-3 text-sm text-teal" onClick={() => { setPicker(null); document.getElementById(id)?.focus({ preventScroll: true }) }}>Cancel</button>
      </div>
    </fieldset> : null}
    <span id={hintId} className="field-hint">{legacy ? 'Date precision unverified. The stored month and day are not confirmed. Enter only the date you know to clarify it.' : validPrecision === 'year' ? 'Year only — no month or day supplied.' : validPrecision === 'month' ? 'Month and year — no day supplied.' : validPrecision === 'day' ? 'Full date supplied.' : yearOnly ? 'Optional — select or enter only the year.' : 'Optional — enter only the date information you know.'}{helper ? ` ${helper}` : ''}</span>
    {legacy && validPrecision === 'year' ? <button type="button" className="min-h-11 self-start rounded-lg border border-line bg-white px-3 text-sm font-semibold text-teal" disabled={disabled} onClick={() => onChange(displayValue, 'year')}>Use year only</button> : null}
    {invalid ? <span id={errorId} className="field-hint text-alert" role="alert">{invalid}</span> : null}
  </div>
}
