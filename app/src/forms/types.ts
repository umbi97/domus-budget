import type { ReactNode } from 'react'
import type { Values } from '../state/draft'

/** What the three ledger forms and the investment one have in common. */
export interface FormProps<T> {
  /** The record being corrected. Left out, a new one is made. */
  existing?: T | null
  /** The figure from the keypad. Left out, the form asks for it itself. */
  cents?: number | null
  /** Runs once it is on the device; the message is what to say about it. */
  onSaved: (message: string) => void
  /** Buttons that go beside Save. */
  aside?: ReactNode
  /** What was typed in it before, and where to keep what is typed now. */
  draft?: Values
  onDraft?: (values: Values | null) => void
}
