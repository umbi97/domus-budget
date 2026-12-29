import type { ReactNode } from 'react'

/** One entry in a list. A button where it can be opened; where it cannot, plain
    text, with nothing that looks as if it could. */
export function RowLine({ glyph, title, marks, sub, right, onOpen, label, quiet }: {
  glyph?: ReactNode
  title: ReactNode
  /** Beside the title: how the entry stands. */
  marks?: ReactNode
  sub?: ReactNode
  right?: ReactNode
  onOpen?: () => void
  label?: string
  quiet?: boolean
}) {
  const inside = (
    <>
      {glyph ?? <span />}
      <span className="row__body">
        <span className="row__top">
          <span className="row__title">{title}</span>
          {marks}
        </span>
        {sub ? <span className="row__sub">{sub}</span> : null}
      </span>
      {right ? <span className="row__right">{right}</span> : null}
    </>
  )
  const className = `row ${quiet ? 'row--quiet' : ''}`
  if (!onOpen) return <div className={`${className} row--static`}>{inside}</div>
  return <button type="button" className={className} aria-label={label} onClick={onOpen}>{inside}</button>
}
