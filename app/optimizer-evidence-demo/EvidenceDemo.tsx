'use client'

import { useState } from 'react'
import { EvidenceSuggestion } from '@/components/optimizer/EvidenceSuggestion'
import { JobEvidenceMap } from '@/components/optimizer/JobEvidenceMap'
import { jobEvidenceMap } from '@/lib/optimizer/v3/jobEvidenceMap'
import type { Requirement } from '@/lib/optimizer/v3/engine'
import type { CareerProfileFull } from '@/types/careerProfile'

const req = (term: string, extras: Partial<Requirement> = {}): Requirement => ({
  term, importance: 'must', kind: 'responsibility', group: 'C', location: null, quote: null, ...extras,
})
const samples = [
  {
    label: 'Technician → Maintenance',
    description: 'An instrument technician is applying for an instrument maintenance role.',
    title: 'Instrument Maintenance Technician',
    advert: 'Experience with loop checks and transmitter calibration. Handover documentation preferred. Electrical isolation permit required.',
    role: { id: 'role', role: 'Instrument Technician', company: 'Example Controls', highlights: ['Performed loop checks and documented equipment readings.', 'Prepared equipment test records.'] },
    requirements: [
      req('loop checks', { group: 'A', location: 'role' }),
      req('transmitter calibration', { group: 'B', location: 'role', quote: 'Performed loop checks' }),
      req('Handover documentation', { group: 'B', location: 'role', quote: 'Prepared equipment test records', importance: 'nice' }),
      req('Electrical isolation permit', { kind: 'licence' }),
    ],
    ask: ['transmitter calibration', 'Handover documentation'],
  },
  {
    label: 'Supervisor → Manager',
    description: 'A guest services supervisor is applying for a hotel operations manager role.',
    title: 'Hotel Operations Manager',
    advert: 'Shift scheduling and budget ownership are required. Vendor coordination preferred.',
    role: { id: 'role', role: 'Guest Services Supervisor', company: 'Example Hotel', highlights: ['Handled shift scheduling and supported supplier calls.'] },
    requirements: [
      req('Shift scheduling', { group: 'A', location: 'role' }),
      req('budget ownership'),
      req('Vendor coordination', { group: 'B', location: 'role', quote: 'supported supplier calls', importance: 'nice' }),
    ],
    ask: ['Vendor coordination'],
  },
  {
    label: 'Accountant → Senior Accountant',
    description: 'An accountant is applying for a role that uses different wording for a skill they already have.',
    title: 'Senior Accountant',
    advert: 'Month-end close experience and SAP FI required. Bachelor of Commerce preferred.',
    role: { id: 'role', role: 'Accountant', company: 'Example Logistics', highlights: ['Prepared reconciliations for month-end close.'] },
    requirements: [
      req('Month-end close', { group: 'A', location: 'role' }),
      req('SAP FI', { kind: 'tool' }),
      req('Bachelor of Commerce', { kind: 'education', group: 'A', importance: 'nice', educationAssessment: { status: 'met', reason: 'recorded_degree', evidence: 'B.Com' } }),
    ],
    ask: ['SAP FI'],
  },
]

export function EvidenceDemo() {
  const [selected, setSelected] = useState(0)
  const [checkedTerms, setCheckedTerms] = useState<string[]>([])
  const sample = samples[selected]
  const profile = { work_experience: [sample.role] } as unknown as CareerProfileFull
  const rows = jobEvidenceMap(profile, sample.requirements, sample.advert, new Set(sample.ask))
  return <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 py-7 text-ink sm:px-6">
    <header className="space-y-2 rounded-card border border-line bg-white p-5">
      <p className="type-caption font-semibold text-teal">GCC Mentor · Private preview</p>
      <h1 className="type-h1 font-semibold">Try the Job Evidence Map</h1>
      <p className="type-helper text-ink-soft">These are fictional profiles and job adverts with preset analysis results. The same evidence checks and display run here; no AI, credits or saved data are used.</p>
    </header>
    <div className="flex flex-wrap gap-2" role="group" aria-label="Choose a sample career">
      {samples.map((item, idx) => <button key={item.label} type="button" aria-pressed={idx === selected} onClick={() => { setSelected(idx); setCheckedTerms([]) }}
        className={`min-h-11 rounded-ctl border px-3 type-helper font-semibold ${idx === selected ? 'border-teal bg-teal-soft text-teal' : 'border-line bg-white text-ink'}`}>{item.label}</button>)}
    </div>
    <section className="space-y-3 rounded-card border border-line bg-white p-4" aria-label="Selected fictional job">
      <h2 className="type-label font-semibold">{sample.title}</h2>
      <p className="type-helper text-ink-soft">{sample.description}</p>
      <p className="type-helper text-ink-soft"><strong className="text-ink">Sample advert:</strong> {sample.advert}</p>
      <div className="space-y-2 rounded-ctl border border-line bg-canvas p-3">
        <h3 className="type-label font-semibold">{selected === 2 ? 'Choose skills for this resume only' : 'Choose additional duties you have actually performed'}</h3>
        <p className="type-helper text-ink-soft">Tick only what is true. This sample does not save anything.</p>
        {rows.filter(row => row.status === 'ask').map(row => <EvidenceSuggestion key={row.term} term={row.term} importance={row.importance}
          kind={selected === 2 ? 'skill' : 'duty'} evidence={row} roleLabel={`${sample.role.role} · ${sample.role.company}`} sourceQuote={row.source?.quote}
          checked={checkedTerms.includes(row.term)} onChange={checked => setCheckedTerms(prev => checked ? [...prev, row.term] : prev.filter(term => term !== row.term))} />)}
        <p role="status" className="type-helper font-semibold text-teal">{checkedTerms.length} selected for this sample resume</p>
      </div>
      <JobEvidenceMap key={selected} rows={rows.filter(row => row.status !== 'ask')} />
    </section>
  </main>
}
