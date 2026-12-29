import { t } from '../core/i18n.js'
import { dismiss, useToasts } from '../state/toast'
import { Icon } from './Icon'

/** One on the page and one in every dialog; the topmost is the one that speaks.
    Two regions each, there before there is anything to say: a screen reader
    announces what changes inside one, not one that has just appeared. */
export function ToastDock() {
  const toasts = useToasts()
  return (
    <div className="toast-dock">
      {(['err', 'ok'] as const).map((kind) => (
        <div key={kind} className="toast-dock__pile" role={kind === 'err' ? 'alert' : 'status'}>
          {toasts.filter((toast) => toast.kind === kind).map(({ id, message, action }) => (
            <div className="toast" key={id} data-kind={kind}>
              <Icon name={kind === 'err' ? 'alert' : 'check'} size={17} strokeWidth={2} />
              <span className="toast__says">{message}</span>
              {action ? (
                <button
                  type="button"
                  className="toast__undo"
                  onClick={() => {
                    dismiss(id)
                    action.fn()
                  }}
                >
                  {action.label}
                </button>
              ) : (
                <button type="button" className="toast__x" aria-label={t('common.close')} onClick={() => dismiss(id)}>
                  <Icon name="close" size={14} strokeWidth={2} />
                </button>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}
