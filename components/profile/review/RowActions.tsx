'use client'

import { useId, useRef, useState } from 'react'
import { EllipsisHorizontalIcon } from '@heroicons/react/24/outline'

export function RowActions({ name, index, count, onMove, onRemove, onUndo }: {
  name: string
  index: number
  count: number
  onMove: (direction: -1 | 1) => void
  onRemove: () => void
  onUndo?: () => void
}) {
  const id = useId()
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const close = () => { setOpen(false); trigger.current?.focus({ preventScroll: true }) }
  const perform = (action: () => void) => { close(); action() }
  const button = 'min-h-11 rounded-ctl px-2 type-caption hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal disabled:opacity-40'
  return <div className="min-w-0" data-profile-row-actions onKeyDown={event => { if (open && event.key === 'Escape') { event.stopPropagation(); close() } }}>
    <button type="button" className="inline-flex min-h-11 items-center gap-1.5 rounded-ctl px-2 type-caption text-teal hover:bg-teal-soft focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal" aria-label={`Actions for ${name}`} aria-expanded={open} aria-controls={id} ref={trigger} onClick={() => setOpen(value => !value)}><EllipsisHorizontalIcon className="size-5" aria-hidden="true" />Actions</button>
    <div id={id} data-profile-row-action-list hidden={!open} role="group" aria-label={`Record actions for ${name}`} className={open ? 'flex flex-wrap gap-x-1 border-t border-line' : undefined}>
      <button type="button" className={button} disabled={index === 0} onClick={() => perform(() => onMove(-1))} aria-label={`Move ${name} up`}>Move up</button>
      <button type="button" className={button} disabled={index >= count - 1} onClick={() => perform(() => onMove(1))} aria-label={`Move ${name} down`}>Move down</button>
      {onUndo ? <button type="button" className={button} onClick={() => perform(onUndo)} aria-label={`Undo changes to ${name}`}>Undo</button> : null}
      <button type="button" className={`${button} text-alert`} onClick={() => perform(onRemove)} aria-label={`Remove ${name}`}>Remove</button>
    </div>
  </div>
}
