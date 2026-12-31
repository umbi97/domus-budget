import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SelectHTMLAttributes,
} from 'react'
import { t } from '../core/i18n.js'
import { hold } from '../core/unsaved.js'
import { drawnIcon } from '../lib/icons'
import { marksOf } from '../lib/members'
import { useBudget } from '../state/budget'
import { useReplica } from '../state/replica'
import type { Row } from '../state/types'
import { Around, type Changed } from '../state/unsaved'
import { windows } from '../state/windows'
import { Icon, type IconName } from './Icon'
import { ToastDock } from './ToastDock'

/* --- button --------------------------------------------------------------- */

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'primary' | 'danger' | 'quiet'
  size?: 'sm' | 'md' | 'lg'
  block?: boolean
  loading?: boolean
  icon?: IconName
  ref?: Ref<HTMLButtonElement>
}

export function Button({
  variant = 'default', size = 'md', block, loading, icon, children,
  className = '', disabled, ...rest
}: ButtonProps) {
  const cls = [
    'btn',
    variant !== 'default' && `btn--${variant}`,
    size !== 'md' && `btn--${size}`,
    block && 'btn--block',
    className,
  ].filter(Boolean).join(' ')
  return (
    <button
      type="button"
      className={cls}
      data-loading={loading || undefined}
      aria-busy={loading || undefined}
      disabled={disabled || loading}
      {...rest}
    >
      {icon ? <Icon name={icon} size={size === 'sm' ? 15 : 17} /> : null}
      {children}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName
  label: string
  size?: number
}

export function IconButton({ icon, label, size = 19, className = '', ...rest }: IconButtonProps) {
  return (
    <button type="button" className={`icon-btn ${className}`} aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  )
}

/* --- fields --------------------------------------------------------------- */

export interface ControlProps {
  id: string
  'aria-describedby'?: string
  'aria-invalid'?: true
}

/** A label, its control, and what can be said about them.
    With one control, pass a function: it gets the id the label points at. With
    several (chips, a pair of dates), pass them as they are and they become a
    named group: a <label> around them would send a tap on the words to the
    first button, and change the value without a sound. */
export function Field({
  label, name, hint, error, children, className = '',
}: {
  label: string
  /** What useErrors calls this field, to find it when it needs attention. */
  name?: string
  hint?: ReactNode
  error?: string
  children: ReactNode | ((control: ControlProps) => ReactNode)
  className?: string
}) {
  const id = useId()
  const noteId = `${id}-note`
  const errorId = `${id}-error`
  const describedBy = [error && errorId, hint && noteId].filter(Boolean).join(' ') || undefined
  const single = typeof children === 'function'

  return (
    <div
      className={`field ${className}`}
      data-field={name}
      {...(single ? {} : {
        role: 'group', 'aria-labelledby': `${id}-label`, 'aria-describedby': describedBy,
      })}
    >
      {single
        ? <label className="legend" htmlFor={id}>{label}</label>
        : <span className="legend" id={`${id}-label`}>{label}</span>}
      {single
        ? children({ id, 'aria-describedby': describedBy, 'aria-invalid': error ? true : undefined })
        : children}
      {error ? (
        <p className="field-error" id={errorId}>
          <Icon name="alert" size={14} />
          {error}
        </p>
      ) : null}
      {hint ? <p className="field-hint" id={noteId}>{hint}</p> : null}
    </div>
  )
}

export function Input({
  className = '', ...rest
}: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return <input className={`input ${className}`} autoComplete="off" {...rest} />
}

export function Select({ className = '', children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={`input ${className}`} {...rest}>{children}</select>
}

/* --- chip: an active filter, removable one at a time ---------------------- */

export function Chip({ children, onRemove, removeLabel }: {
  children: ReactNode
  onRemove: () => void
  removeLabel: string
}) {
  return (
    <span className="chip">
      {children}
      <button type="button" className="chip__x" onClick={onRemove} aria-label={removeLabel}>
        <Icon name="close" size={12} strokeWidth={2} />
      </button>
    </span>
  )
}

/* --- segmented: one of a few, all of them in sight ------------------------ */

export interface SegmentOption<T extends string> {
  value: T
  label: string
  icon?: IconName
}

export function Segmented<T extends string>({
  options, value, onChange, ink, wrap, label, className = '',
}: {
  options: SegmentOption<T>[]
  /** Null while none of them applies. */
  value: T | null
  onChange: (value: T) => void
  ink?: boolean
  wrap?: boolean
  /** Left out inside a Field, which names the group already. */
  label?: string
  className?: string
}) {
  const chosen = options.findIndex((option) => option.value === value)

  // One stop for the Tab key, then the arrows, as for any set of radio buttons.
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key]
    if (!step) return
    event.preventDefault()
    const next = (index + step + options.length) % options.length
    onChange(options[next].value)
    const buttons = event.currentTarget.parentElement?.children
    ;(buttons?.[next] as HTMLElement | undefined)?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={['segmented', ink && 'segmented--ink', wrap && 'segmented--wrap', className]
        .filter(Boolean).join(' ')}
    >
      {options.map((option, index) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={index === chosen}
          tabIndex={index === Math.max(chosen, 0) ? 0 : -1}
          className="segmented__item"
          onClick={() => onChange(option.value)}
          onKeyDown={(event) => onKeyDown(event, index)}
        >
          {option.icon ? <Icon name={option.icon} size={14} /> : null}
          {option.label}
        </button>
      ))}
    </div>
  )
}

/* --- member marks --------------------------------------------------------- */

export function MemberMark({ id, size = 'md' }: { id: string; size?: 'sm' | 'md' | 'lg' }) {
  const mark = marksOf(useReplica().users).get(id)
  return (
    <span
      className={`mark ${size === 'md' ? '' : `mark--${size}`}`}
      data-screen={mark?.screen ?? 'open'}
      title={mark?.name}
      aria-hidden
    >
      <span>{mark?.initials ?? '?'}</span>
    </span>
  )
}

export function MemberStack({ ids, size = 'sm', max = 4 }: {
  ids: string[]
  size?: 'sm' | 'md'
  max?: number
}) {
  const marks = marksOf(useReplica().users)
  const shown = ids.slice(0, max)
  const rest = ids.length - shown.length
  return (
    <span
      className="mark-stack"
      role="img"
      aria-label={ids.map((id) => marks.get(id)?.name).filter(Boolean).join(', ')}
    >
      {shown.map((id) => <MemberMark key={id} id={id} size={size} />)}
      {rest > 0 ? (
        <span className={`mark ${size === 'sm' ? 'mark--sm' : ''}`} data-screen="open" aria-hidden>
          <span>+{rest}</span>
        </span>
      ) : null}
    </span>
  )
}

/* --- category glyph ------------------------------------------------------- */

export function Glyph({ icon, name = 'tag', income, size = 18 }: {
  /** The emoji stored with the category or the asset, if it has one. */
  icon?: string
  /** What to draw when it has none. */
  name?: IconName
  income?: boolean
  size?: number
}) {
  const drawn = icon ? drawnIcon(icon) : name
  return (
    <span className={`glyph ${income ? 'glyph--in' : ''}`} aria-hidden>
      {drawn
        ? <Icon name={drawn} size={size} />
        : <span className="glyph__own">{icon}</span>}
    </span>
  )
}

/* --- stamp ---------------------------------------------------------------- */

const STAMP_INK = {
  green: 'var(--green-deep)',
  violet: 'var(--violet)',
  red: 'var(--red-deep)',
  ink: 'var(--ink-2)',
}

export function Stamp({ children, tone = 'ink', icon, animate }: {
  children: ReactNode
  tone?: keyof typeof STAMP_INK
  icon?: IconName
  animate?: boolean
}) {
  return (
    <span className="stamp" data-animate={animate || undefined} style={{ color: STAMP_INK[tone] }}>
      {icon ? <Icon name={icon} size={10} strokeWidth={2} /> : null}
      {children}
    </span>
  )
}

/** How one entry stands with the server. Nothing, once it is there. */
export function RowStatus({ row }: { row: Row }) {
  if (row._conflict) {
    return (
      <Stamp tone="red" icon="alert">
        {t(row._conflict === 'invoice_number_conflict' ? 'movements.numberTaken' : 'movements.refused')}
      </Stamp>
    )
  }
  if (row._pending) return <Stamp tone="violet" icon="sync">{t('movements.pending')}</Stamp>
  return null
}

/* --- structural ----------------------------------------------------------- */

export function Panel({ title, action, children, className = '', bodyClassName = '' }: {
  title?: string
  action?: ReactNode
  children: ReactNode
  className?: string
  bodyClassName?: string
}) {
  return (
    <section className={`panel ${className}`}>
      {title ? (
        <header className="panel-head">
          <h2 className="legend">{title}</h2>
          {action}
        </header>
      ) : null}
      <div className={bodyClassName}>{children}</div>
    </section>
  )
}

/** Ruled and waiting: the shape of the rows that will fill this, drawn as empty
    rules. Not filled grey bars, which say "still fetching". */
export function EmptyState({ title, says, action, rows = 3 }: {
  title: string
  says?: string
  action?: ReactNode
  rows?: number
}) {
  return (
    <div className="empty">
      <div aria-hidden className="empty__rows">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="empty__row" style={{ opacity: 1 - index * 0.26 }}>
            <span className="empty__glyph" />
            <span className="empty__rule" style={{ width: `${58 - index * 12}%` }} />
            <span className="empty__rule empty__rule--sum" />
          </div>
        ))}
      </div>
      <h3 className="empty__title">{title}</h3>
      {says ? <p className="prose empty__says">{says}</p> : null}
      {action}
    </div>
  )
}

/* --- dialog ---------------------------------------------------------------
   A real <dialog>, so it escapes every overflow ancestor, traps focus and
   closes on Escape without us reimplementing any of it. It is there while it is
   rendered: whoever opens it renders it, and stops when asked to close.
   -------------------------------------------------------------------------- */

export function Dialog({ title, onClose, changed, children, footer }: {
  title: string
  /** Takes it away. With something changed in it, the reader is asked first. */
  onClose: () => void
  /** From a form that is around the window. One inside it is heard anyway. */
  changed?: Changed
  children: ReactNode
  footer?: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const pressedOutside = useRef(false)
  const titleId = useId()
  const [forms] = useState(() => new Set<Changed>())
  const isChanged = () => [changed, ...forms].some((one) => one?.())
  const [asking, setAsking] = useState(false)
  const close = () => (isChanged() ? setAsking(true) : onClose())
  const latest = useRef(close)
  useLayoutEffect(() => { latest.current = close })

  useLayoutEffect(() => {
    const release = hold(() => true, isChanged)
    const gone = windows.opened(() => latest.current())
    const dialog = ref.current!
    const opener = document.activeElement
    // The dialog itself takes the focus: a field would bring the keyboard up
    // over what somebody has just opened to read.
    dialog.showModal()
    dialog.focus()
    return () => {
      release()
      gone()
      dialog.close()
      if (opener instanceof HTMLElement && opener.isConnected) opener.focus({ preventScroll: true })
    }
  }, [])

  return (
    <dialog
      ref={ref}
      className="dialog"
      tabIndex={-1}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // From a dialog opened on top of this one, or from the file picker.
        if (event.target !== ref.current) return
        event.preventDefault()
        close()
      }}
      // A browser may close it all the same, on a second Escape.
      onClose={() => {
        if (!ref.current || ref.current.open) return
        if (isChanged()) ref.current.showModal()
        close()
      }}
      // Both ends of the click: selecting text in a field and letting go outside
      // would otherwise close the form and lose what is in it.
      onPointerDown={(event) => { pressedOutside.current = event.target === ref.current }}
      onClick={(event) => {
        if (event.target === ref.current && pressedOutside.current) close()
      }}
    >
      <div className="dialog__panel">
        <header className="dialog__head">
          <h2 id={titleId}>{title}</h2>
          <IconButton icon="close" label={t('common.close')} onClick={close} />
        </header>
        <Around value={forms}>
          <div className="dialog__body">{children}</div>
          {footer ? <div className="dialog__foot">{footer}</div> : null}
        </Around>
      </div>
      <ToastDock />
      {asking ? (
        <Confirm
          title={t('unsaved.title')}
          says={t('unsaved.says')}
          stay={t('unsaved.stay')}
          action={t('unsaved.leave')}
          onConfirm={onClose}
          onClose={() => setAsking(false)}
        />
      ) : null}
    </dialog>
  )
}

/** The one question worth stopping somebody for: is it all right to lose this? */
export function Confirm({ title, says, action, stay, onConfirm, onClose }: {
  title: string
  says: string
  action: string
  /** What the way back is called, where "Cancel" could mean either. */
  stay?: string
  onConfirm: () => void
  onClose: () => void
}) {
  return (
    <Dialog
      title={title}
      onClose={onClose}
      footer={(
        <>
          <Button onClick={onClose}>{stay ?? t('common.cancel')}</Button>
          <Button variant="danger" onClick={onConfirm}>{action}</Button>
        </>
      )}
    >
      <p className="prose">{says}</p>
    </Dialog>
  )
}

/* --- read-only notice -----------------------------------------------------
   Not a disabled form and not an error: its own small, finished statement.
   -------------------------------------------------------------------------- */

export function ReadOnlyNote() {
  const { name } = useBudget()
  return (
    <div className="readonly">
      <Icon name="lock" size={18} />
      <div>
        <p className="readonly__title">{t('add.readOnly.title', { name })}</p>
        <p className="prose">{t('add.readOnly.body')}</p>
      </div>
    </div>
  )
}
