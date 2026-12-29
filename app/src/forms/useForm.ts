import { useCallback, useRef, useState } from 'react'
import { t } from '../core/i18n.js'
import { toast } from '../state/toast'

/** Field name, whether it is fine, and what to say when it is not. */
export type Check = [name: string, ok: boolean, message: string]

const CONTROLS = 'input, select, textarea, button'

/** What every form in the app does the same way: marks what is wrong next to
    where it is wrong, says it aloud, takes the reader there; and saves once,
    however many times the button is tapped. */
export function useForm() {
  const root = useRef<HTMLDivElement>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const busy = useRef(false)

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

  return { root, errors, passes, saving, once }
}
