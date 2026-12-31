import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { hold } from '../core/unsaved.js'

export type Changed = () => boolean

/** Where a form says that it was changed: the window around it, which then asks
    before it closes, or the slip, which keeps what was typed. */
export const Around = createContext<Set<Changed> | null>(null)

/** Compares what a form holds with what it held when it opened, so that
    something typed and taken back is not a change. What the app fills in by
    itself is not to be among the values.

    What it returns is for a form that draws its own window: it stands around
    the window and not in it, so the window has to be told. */
export function useChanged(values: unknown): Changed {
  const now = JSON.stringify(values)
  const [first] = useState(now)
  const changed = useRef(false)
  useLayoutEffect(() => { changed.current = now !== first })
  const one = useCallback(() => changed.current, [])
  const around = useContext(Around)
  useEffect(() => {
    if (!around) return hold(one, one)
    around.add(one)
    return () => { around.delete(one) }
  }, [around, one])
  return one
}
