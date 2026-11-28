import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

/**
 * Card — a quiet boundary for a distinct form or result.
 *
 * ONE TONE. The `dark` and `dark-interactive` variants were removed
 * 2026-11-28: they belonged to the navy dark theme (`border-hairline
 * bg-surface`) and every one of the ~50 `<Card>` call sites in the app uses
 * `light` or the default. Keeping them meant shipping a border and background
 * value for a theme that no longer exists.
 *
 * `tone` is retained as an explicit prop so the existing call sites that pass
 * `tone="light"` keep compiling unchanged.
 */
const cardVariants = cva('ui-surface rounded-card border font-redesign-sans', {
  variants: {
    tone: {
      light: 'border-line bg-white',
    },
  },
  defaultVariants: {
    tone: 'light',
  },
})

export interface CardProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof cardVariants> {}

const Card = React.forwardRef<HTMLDivElement, CardProps>(
  ({ className, tone, ...props }, ref) => (
    <div ref={ref} className={cn(cardVariants({ tone }), className)} {...props} />
  )
)
Card.displayName = 'Card'

export { Card, cardVariants }
