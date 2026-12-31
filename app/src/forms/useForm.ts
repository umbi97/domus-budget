import { useCallback, useEffect, useRef, useState } from 'react'
import { t } from '../core/i18n.js'
import { toast } from '../state/toast'
import { useChanged } from '../state/unsaved'

/** Field name, whether it is fine, and what to say when it is not. */
export type Check = [name: string, ok: boolean, message: string]

const CONTROLS = 'input, select, textarea, button'

/** What every form in the app does the same way: marks what is wrong next to
    where it is wrong, says it aloud, takes the reader there; and saves once,
    however many times the button is tapped.

    `values` is what somebody typed or chose in it. Closing the window asks first
    if it is no longer what it was, and `onDraft` is told each time it changes.
    A form that draws its own window hands it `changed`. */
export function useForm<V>(values?: V, onDraft?: (values: V | null) => void) {
  const root = useRef<HTMLDivElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

  const changed = useChanged(values)
  const now = JSON.stringify(values)
  const told = useRef(now)
  useEffect(() => {
    if (told.current === now) return
    told.current = now
    onDraft?.(values!)
  })

  const passes = useCallback((checks: Check[]) => {
    const failed = checks.filter(([, ok]) => !ok)
    setErrors(Object.fromEntries(failed.map(([name, , message]) => [name, message])))
    if (!failed.length) return true
    toast(failed.length === 1 ? failed[0][2] : t('form.checkFields', { count: failed.length }), 'err')
    const field = root.current?.querySelector<HTMLElement>(`[data-field="${failed[0][0]}"]`)
    field?.querySelector<HTMLElement>(CONTROLS)?.focus({ preventScroll: true })
    field?.scrollIntoView({ block: 'center' })
    return false
  }, [])

  // The flag, and not only the state: two taps can arrive before React has
  // drawn the button disabled.
  const once = useCallback(async (save: () => Promise<unknown>) => {
    if (busy.current) return
    busy.current = true
    setSaving(true)
    try {
      await save()
    } catch (error) {
      toast(error instanceof Error ? error.message : String(error), 'err')
    } finally {
      busy.current = false
      setSaving(false)
    }
  }, [])

  /** Around what writes a new entry. The draft goes at the same moment: found
      again beside the entry it became, it would be recorded twice. */
  const writing = async <T>(write: () => Promise<T>): Promise<T> => {
    onDraft?.(null)
    try {
      return await write()
    } catch (error) {
      onDraft?.(values!)
      throw error
    }
  }

  return { root, errors, passes, saving, once, writing, changed }
}
