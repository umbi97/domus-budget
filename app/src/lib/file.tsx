import { useRef, type ReactNode } from 'react'

/** Asks for a file. The input has to stay on the screen until one is chosen, also
    if what asked for it does not: on a phone that takes a while. */
export function useFile(accept: string, onFile: (file: File) => void): { input: ReactNode; choose: () => void } {
  const ref = useRef<HTMLInputElement>(null)
  const input = (
    <input
      ref={ref}
      type="file"
      accept={accept}
      hidden
      onChange={(event) => {
        const [file] = event.target.files ?? []
        // The same file again, after it has changed, is another choice.
        event.target.value = ''
        if (file) onFile(file)
      }}
    />
  )
  return { input, choose: () => ref.current?.click() }
}
