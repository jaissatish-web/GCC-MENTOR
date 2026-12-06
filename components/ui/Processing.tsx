'use client'

import { useEffect, useState } from 'react'
import { CheckIcon } from '@heroicons/react/24/outline'
import { cn } from '@/lib/utils'

/**
 * What the product looks like while it is working.
 *
 * FOUNDER REQUEST 2026-09-10: "while an API call runs the screen looks static
 * — make something visually dynamic, circular, moving, so the user feels
 * something big is processing." He was right about how bad it was. Cover
 * letter generation — a real model call — showed the word "Generating…" on its
 * button and nothing else. The free scorecard pulsed three dots at once, so it
 * never looked like it was getting anywhere. The optimizer's dark screens did
 * name real steps, but nothing moved except a tick every fifteen seconds, and
 * fifteen seconds of stillness on a slow connection reads as a crash.
 *
 * THREE PIECES, so each wait keeps its own words:
 *   · `ProcessingOrbit` — the moving art. Three rings turning at different
 *     speeds and in both directions, a dot riding each, a core that breathes,
 *     and ripples leaving it.
 *   · `ProcessingSteps` — the named steps, and a rotating note beneath them.
 *   · `ProcessingInline` — both, compressed, for a wait inside a card.
 *
 * THE ONE THING IT WILL NOT DO IS INVENT PROGRESS. There is no percentage and
 * no bar that fills. None of these calls reports progress — each is a single
 * request that answers once — so any number would be made up, and a made-up
 * "73%" on the screen where someone is waiting to trust an AI with their career
 * is this product breaking its own promise at the worst possible moment. What
 * is shown instead is all true: that it is running (the motion), what it is
 * doing (steps that name real stages of the pipeline), and a note about what
 * this service does and why. A timed workflow focus may move between the listed tasks, but green ticks
 * require explicit service-confirmed completion. The final focus holds until
 * the answer arrives rather than pretending to finish.
 *
 * NO TIMINGS (founder decision 2026-09-11). This used to show a running clock
 * and an estimate beside it — "usually about 20 seconds". The estimates were
 * local measurements, and production runs about 2.8× slower, so they were a
 * promise the product could not keep; an estimate that runs over tells the
 * user something is wrong when nothing is. The clock was true, but on a slow
 * minute all it did was count how long someone had been waiting. In their
 * place each wait passes its own `notes`: short sentences, each true of THAT
 * service (lib/processingNotes.ts cites the source of every one), rotating so
 * there is always something to read.
 *
 * MOTION IS AN ENHANCEMENT. Every animated element carries
 * `motion-reduce:animate-none`, so a user who has asked for reduced motion
 * gets still rings and the same steps and notes. The art is `aria-hidden`;
 * the active step is announced through a polite live region instead. Notes
 * are not announced — a sentence every few seconds read aloud would drown the
 * one announcement that matters, the step changing.
 *
 * Transform and opacity only, so it all runs on the compositor and costs a
 * slow phone nothing while it is also waiting on the network.
 */

type Tone = 'dark' | 'light'

/** How long each note stays up — long enough to read one sentence. */
const NOTE_MS = 5500

/**
 * Cycles through `count` notes, looping. Unlike the steps, notes are not
 * progress, so coming round again claims nothing.
 */
function useRotation(count: number, ms: number = NOTE_MS): number {
  const [i, setI] = useState(0)
  useEffect(() => {
    if (count < 2) return
    const t = window.setInterval(() => setI((n) => (n + 1) % count), ms)
    return () => window.clearInterval(t)
  }, [count, ms])
  return count === 0 ? 0 : i % count
}

/**
 * The moving art — v2 (founder, 2026-10-02: "premium, clean, digitally
 * improved… something stunning is coming", identical everywhere).
 *
 * Three COMETS instead of flat arcs: each is a ring whose colour fades along
 * its length into a glowing head (a conic gradient masked to a ring), so the
 * motion reads as light travelling, not a spinner. Around them a faint
 * digital dial, a few particles on their own slow orbits, rings that leave
 * the core, a soft halo, and a glossy core with a light sweep across it.
 *
 * Every moving layer is its own square rotating about its centre, and only
 * transform and opacity animate, so the compositor does all the work. Small
 * sizes (inline waits) keep the comets and the core and drop the detail that
 * would only be noise at 60px. One component, so every AI wait in the
 * product shows the same art.
 */
const ART = {
  light: {
    track: 'rgba(103,213,244,0.28)',
    comet1: '109,231,255',
    comet2: '191,181,255',
    comet3: '221,247,255',
    particle: '#BFF5FF',
    dial: 'rgba(116,215,241,0.58)',
    halo: 'radial-gradient(circle, rgba(115,225,255,0.23) 0%, rgba(179,165,255,0.12) 40%, transparent 70%)',
    ripple: 'rgba(136,226,255,0.46)',
  },
  dark: {
    track: 'rgba(190,239,255,0.19)',
    comet1: '172,242,255',
    comet2: '210,195,255',
    comet3: '235,251,255',
    particle: '#DDFBFF',
    dial: 'rgba(188,236,255,0.56)',
    halo: 'radial-gradient(circle, rgba(138,226,255,0.26) 0%, rgba(190,167,255,0.15) 40%, transparent 70%)',
    ripple: 'rgba(179,239,255,0.52)',
  },
} as const

/** A ring of `width` px whose colour fades along `sweep` degrees into a glowing head at 12 o'clock. */
function Comet({ inset, width, rgb, sweep, reverse, track, head, className }: {
  inset: string
  width: number
  rgb: string
  sweep: number
  /** Turning anticlockwise: the tail then trails on the other side of the head. */
  reverse?: boolean
  track: string
  head: number
  className: string
}) {
  const ring = `radial-gradient(farthest-side, transparent calc(100% - ${width}px), #000 calc(100% - ${width - 0.5}px))`
  const gradient = reverse
    ? `conic-gradient(from 0deg, rgba(${rgb},1) 0deg, rgba(${rgb},0) ${sweep}deg, transparent ${sweep}deg)`
    : `conic-gradient(from ${-sweep}deg, transparent 0deg, rgba(${rgb},0) 0deg, rgba(${rgb},1) ${sweep}deg, transparent ${sweep}deg)`
  return (
    <div className={cn('absolute motion-reduce:animate-none', className)} style={{ inset }}>
      <div className="absolute inset-0 rounded-full" style={{ boxShadow: `inset 0 0 0 ${Math.max(1, width / 2)}px ${track}` }} />
      <div className="absolute inset-0 rounded-full" style={{ background: gradient, WebkitMask: ring, mask: ring }} />
      <span
        className="absolute left-1/2 rounded-full"
        style={{
          width: head,
          height: head,
          top: width / 2 - head / 2,
          marginLeft: -head / 2,
          background: `rgb(${rgb})`,
          boxShadow: `0 0 ${head * 1.6}px ${head * 0.5}px rgba(${rgb},0.65)`,
        }}
      />
    </div>
  )
}

export function ProcessingOrbit({
  tone = 'light',
  size = 176,
  glyph = 'G',
  variant,
  className,
}: {
  tone?: Tone
  /** Diameter in px. The page screens use ~176; inline waits use ~60. */
  size?: number
  /** What sits in the core. The brand mark by default. */
  glyph?: React.ReactNode
  variant?: 'optimizer'
  className?: string
}) {
  const optimizer = variant === 'optimizer'
  const c = optimizer ? {
    ...ART.dark, comet1: '40,236,255', comet2: '73,250,178', comet3: '123,180,255',
    particle: '#96FFE4', dial: 'rgba(105,231,237,0.47)',
    halo: 'radial-gradient(circle, rgba(30,232,210,0.22) 0%, rgba(19,136,195,0.12) 42%, transparent 70%)',
  } : ART[tone]
  const small = size < 96
  // Line weights scale with size, clamped so a 56px orbit still reads.
  const w = (f: number, min: number) => Math.max(min, Math.round(size * f * 10) / 10)

  return (
    <div aria-hidden="true" data-processing-orbit className={cn('relative isolate shrink-0', className)} style={{ width: size, height: size, maxWidth: '100%' }}>
      {/* Stationary circuit reticle; motion stays inside this fixed-size frame. */}
      {!small ? <svg viewBox="0 0 100 100" className="pointer-events-none absolute inset-[8%] size-[84%]" fill="none" stroke={c.dial} strokeWidth="0.65">
        <path d="M8 31V15h16M76 15h16v16M92 69v16H76M24 85H8V69M0 50h12m76 0h12M50 0v12m0 76v12" />
        <path d="M27 31h8l7 7m31-7h-8l-7 7M27 69h8l7-7m31 7h-8l-7-7" />
        <rect x="43" y="43" width="14" height="14" rx="3" stroke={c.particle} />
        <circle cx="50" cy="50" r="36" strokeDasharray="1 8" />
      </svg> : null}
      {/* Halo — the soft light the whole thing sits in. */}
      <div className="absolute -inset-[18%] rounded-full animate-halo motion-reduce:animate-none" style={{ background: c.halo }} />

      {!small ? (
        <>
          {/* Rings leaving the core, half a cycle apart. */}
          {[0, 1.5].map((delay) => (
            <span
              key={delay}
              className="absolute inset-[4%] rounded-full animate-ring-out motion-reduce:hidden"
              style={{ border: `1px solid ${c.ripple}`, animationDelay: `${delay}s` }}
            />
          ))}
          {/* The digital dial: fine ticks, turning very slowly. */}
          <div className="absolute inset-0 animate-dial motion-reduce:animate-none">
            <svg viewBox="0 0 100 100" className="size-full">
              <circle cx="50" cy="50" r="49" fill="none" stroke={c.dial} strokeWidth="1.6" strokeDasharray="0.35 2.2" />
              <circle cx="50" cy="50" r="49" fill="none" stroke={c.dial} strokeWidth="3" strokeDasharray="0.6 25.06" />
            </svg>
          </div>
          {/* Particles, each on its own slow orbit. */}
          {[
            { inset: '6%', anim: 'animate-particle-1', d: 3, at: 'top' },
            { inset: '19%', anim: 'animate-particle-2', d: 2.2, at: 'bottom' },
            { inset: '11%', anim: 'animate-particle-3', d: 1.8, at: 'left' },
          ].map((p) => (
            <div key={p.inset} className={cn('absolute motion-reduce:hidden', p.anim)} style={{ inset: p.inset }}>
              <span
                className="absolute rounded-full"
                style={{
                  width: p.d,
                  height: p.d,
                  background: c.particle,
                  boxShadow: `0 0 6px 1px ${c.particle}`,
                  ...(p.at === 'top' ? { top: 0, left: '50%' } : p.at === 'bottom' ? { bottom: 0, left: '50%' } : { left: 0, top: '50%' }),
                }}
              />
            </div>
          ))}
        </>
      ) : null}

      {/* Three comets: slow and wide outside, quick and short inside, the middle one turning back. */}
      <Comet inset={small ? '0%' : '9%'} width={w(0.02, 2.5)} rgb={c.comet1} sweep={150} track={c.track} head={w(0.04, 4)} className="animate-comet-1" />
      <Comet inset={small ? '15%' : '20%'} width={w(0.024, 3)} rgb={c.comet2} sweep={200} reverse track={c.track} head={w(0.036, 3.5)} className="animate-comet-2" />
      <Comet inset={small ? '28%' : '30%'} width={w(0.026, 3)} rgb={c.comet3} sweep={95} track="transparent" head={w(0.03, 3)} className="animate-comet-3" />

      {/* The core: glossy, breathing, with light sweeping round inside it. */}
      <div
        className="absolute inset-[35%] overflow-hidden rounded-full animate-breathe motion-reduce:animate-none"
        style={{
          background: optimizer ? 'radial-gradient(circle at 32% 26%, #147784, #0A3448 54%, #071728)' : 'radial-gradient(circle at 32% 26%, #3B7294 0%, #173D63 54%, #0B1D3D 100%)',
          border: '1px solid rgba(194,242,255,0.8)',
          boxShadow: '0 0 24px 3px rgba(154,232,255,0.36), inset 0 1px 4px rgba(236,249,255,0.6)',
        }}
      >
        <div
          className="absolute -inset-1/2 animate-sheen motion-reduce:hidden"
          style={{ background: 'conic-gradient(from 0deg, transparent 0deg, rgba(255,255,255,0.28) 40deg, transparent 80deg)' }}
        />
        <span
          className="relative flex size-full items-center justify-center font-display font-bold text-white"
          style={{ fontSize: optimizer ? Math.round(size * .15) : 'var(--ui-caption-size)' }}
        >
          {glyph}
        </span>
      </div>
    </div>
  )
}

/**
 * Keep every workflow row and the tallest quotation in layout at all times.
 * A timer only changes focus; it cannot establish that backend work completed.
 * Consumers with real stage events pass completedIndices (and completed on the
 * final response). Existing timer-based consumers remain compatible and honest.
 */
export function ProcessingSteps({
  steps,
  activeIndex,
  completedIndices,
  completed = false,
  stepMs = 4000,
  tone = 'light',
  notes,
  className,
}: {
  steps: readonly string[]
  activeIndex?: number
  /** Only indices confirmed by the service response or a real progress event. */
  completedIndices?: readonly number[]
  /** True only after the operation's successful response. */
  completed?: boolean
  stepMs?: number
  tone?: Tone
  notes?: readonly string[]
  className?: string
}) {
  const [auto, setAuto] = useState(0)
  const controlled = typeof activeIndex === 'number' || completedIndices !== undefined || completed
  useEffect(() => {
    if (controlled || steps.length < 2) return
    const t = window.setInterval(() => setAuto((i) => Math.min(i + 1, steps.length - 1)), stepMs)
    return () => window.clearInterval(t)
  }, [controlled, stepMs, steps.length])

  const done = new Set(completedIndices ?? [])
  const firstUnfinished = steps.findIndex((_, i) => !done.has(i))
  const desired = typeof activeIndex === 'number' ? activeIndex : completedIndices !== undefined ? firstUnfinished : auto
  const active = Math.max(0, Math.min(desired, steps.length - 1))
  const note = useRotation(notes?.length ?? 0)
  const dark = tone === 'dark'
  const allDone = completed || (steps.length > 0 && firstUnfinished === -1)

  return (
    <div data-processing-steps className={cn('flex w-full min-w-0 flex-col gap-3', className)}>
      <p className={cn('type-helper font-semibold', dark ? 'text-white/80' : 'text-ink-soft')}>
        {allDone ? 'Processing complete' : 'Progress'}
      </p>
      <ol className="flex flex-col gap-2.5">
        {steps.map((label, i) => {
          const state = completed || done.has(i) ? 'done' : !allDone && i === active ? 'active' : 'todo'
          return (
            <li key={`${i}:${label}`} data-processing-state={state} aria-current={state === 'active' ? 'step' : undefined}
              className={cn('processing-step flex min-h-11 items-center gap-3 rounded-ctl border px-3 py-2 type-helper transition-colors duration-150', state === 'active' ? 'border-teal/25 bg-teal-soft' : 'border-transparent')}>
              <span aria-hidden="true" className={cn('relative flex size-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold', state === 'done' && 'bg-ok text-white', state === 'active' && 'border-2 border-teal', state === 'todo' && (dark ? 'border border-white/25 text-white/65' : 'border border-line-strong text-ink-muted'))}>
                {state === 'done' ? <CheckIcon className="size-3.5" strokeWidth={3} /> : state === 'active' ? <span className="size-2 rounded-full bg-teal animate-breathe motion-reduce:animate-none" /> : i + 1}
              </span>
              <span className={cn('min-w-0 flex-1 break-words', dark ? state === 'todo' ? 'text-white/65' : 'text-white' : state === 'todo' ? 'text-ink-muted' : 'text-ink')}>{label}</span>
              <span className="sr-only">{state === 'done' ? 'Completed' : state === 'active' ? 'Current workflow stage' : 'Not confirmed complete'}</span>
            </li>
          )
        })}
      </ol>
      {notes && notes.length > 0 ? (
        <div data-processing-notes className="grid min-h-[4.5em] w-full min-w-0 items-start border-t border-line px-1 py-3">
          {notes.map((text, index) => <p key={`${index}:${text}`} aria-hidden={index !== note} className={cn('col-start-1 row-start-1 break-words text-center text-[13px] leading-relaxed', index === note ? 'visible' : 'invisible', dark ? 'text-white/80' : 'text-ink-soft')}><span>{text}</span></p>)}
        </div>
      ) : null}
      <p role="status" aria-live="polite" className="sr-only">{allDone ? 'Processing complete' : steps[active] ?? 'Processing'}</p>
    </div>
  )
}

/** Shared card wait: the orbit never moves when workflow focus or quotes change. */
export function ProcessingInline({
  steps,
  stepMs = 4000,
  notes,
  activeIndex,
  completedIndices,
  completed = false,
  className,
}: {
  steps: readonly string[]
  stepMs?: number
  notes?: readonly string[]
  activeIndex?: number
  completedIndices?: readonly number[]
  completed?: boolean
  className?: string
}) {
  return (
    <div data-processing-inline className={cn('flex w-full min-w-0 flex-col gap-3 py-2', className)}>
      <div className="flex min-w-0 items-center gap-3"><ProcessingOrbit size={72} glyph="AI" /><p className="min-w-0 type-label font-semibold text-ink">Working on your request</p></div>
      <ProcessingSteps steps={steps} stepMs={stepMs} notes={notes} activeIndex={activeIndex} completedIndices={completedIndices} completed={completed} />
    </div>
  )
}
