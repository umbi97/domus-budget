import { useState } from 'react'
import { t } from '../core/i18n.js'
import { Button, Confirm, Field, Input, Panel } from '../components/ui'
import { when } from '../lib/when'
import { useBudget, useCanEdit } from '../state/budget'
import { turnOff, turnOn, useShortcut } from '../state/inbox'
import { toast } from '../state/toast'

/** Payments from the bank's notifications: on or off for this phone, and the two
    things its shortcut needs. How to make the shortcut is in the guide. */
export function PaymentSettings() {
  const budget = useBudget()
  const editable = useCanEdit()
  const shortcut = useShortcut()
  const [busy, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  // A page that came over http may not touch the clipboard.
  const [written, setWritten] = useState(!navigator.clipboard)
  if (!editable || !budget.token || budget.revoked) return null

  const change = async (to: typeof turnOn) => {
    setStopping(false)
    setBusy(true)
    try {
      await to(budget)
    } catch (error) {
      toast((error as Error).message, 'err')
    }
    setBusy(false)
  }
  const copy = async (text: string, says: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast(says)
    } catch {
      setWritten(true)
    }
  }
  const address = new URL('/api/inbox', budget.base_url).href
  const key = `Bearer ${shortcut?.key}`

  return (
    <Panel
      title={t('payments.settings.title')}
      action={<a className="link" href="#/help/payments">{t('payments.settings.guide')}</a>}
      bodyClassName="panel--pad stack"
    >
      <p className="prose quiet">{t('payments.settings.says')}</p>
      {shortcut ? (
        <>
          <p className="prose" role="status">
            {shortcut.heard
              ? t('payments.settings.heard', { when: when(shortcut.heard) })
              : t('payments.settings.notYet')}
          </p>
          {written ? (
            <>
              <Written label={t('payments.settings.address')} value={address} />
              <Written label={t('payments.settings.key')} value={key} />
            </>
          ) : (
            <div className="acts">
              <Button onClick={() => copy(address, t('payments.settings.addressCopied'))}>
                {t('payments.settings.copyAddress')}
              </Button>
              <Button icon="key" onClick={() => copy(key, t('payments.settings.keyCopied'))}>
                {t('payments.settings.copyKey')}
              </Button>
            </div>
          )}
          <div>
            <button type="button" className="link" disabled={busy} onClick={() => setStopping(true)}>
              {t('payments.settings.turnOff')}
            </button>
          </div>
        </>
      ) : (
        <div className="acts">
          <Button loading={busy} onClick={() => change(turnOn)}>{t('payments.settings.turnOn')}</Button>
        </div>
      )}
      {stopping ? (
        <Confirm
          title={t('payments.settings.turnOffTitle')}
          says={t('payments.settings.turnOffSays')}
          action={t('payments.settings.turnOff')}
          onClose={() => setStopping(false)}
          onConfirm={() => change(turnOff)}
        />
      ) : null}
    </Panel>
  )
}

/** To be selected and copied by hand. */
const Written = ({ label, value }: { label: string; value: string }) => (
  <Field label={label}>
    {(control) => (
      <Input {...control} className="code" readOnly value={value} onFocus={(event) => event.target.select()} />
    )}
  </Field>
)
