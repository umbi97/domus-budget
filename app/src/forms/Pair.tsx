import { useEffect, useRef, useState, type FormEvent } from 'react'
import { setActiveBudget } from '../core/db.js'
import { t } from '../core/i18n.js'
import {
  addPaired, attachPaired, opensAnother, pairBudget, PairError, requestPairing, shownBaseUrl,
} from '../core/pairing.js'
import { reload } from '../core/unsaved.js'
import { Button, Dialog, Field, Input } from '../components/ui'
import type { Budget } from '../state/types'
import { useChanged } from '../state/unsaved'
import { useForm } from './useForm'

/** Shown to whoever runs the server, in `manage.py devices`. */
function deviceName(): string {
  const kinds: [RegExp, string][] = [
    [/iPhone/, 'iphone'], [/iPad/, 'ipad'], [/Android/, 'android'], [/Windows/, 'windows'], [/Mac/, 'mac'],
  ]
  const found = kinds.find(([pattern]) => pattern.test(navigator.userAgent))
  return t(`budgets.device.${found ? found[1] : 'other'}`)
}

/** Where the server is, and the code: it answers with everything else. */
export function PairForm({ address: known = '', connect }: {
  address?: string
  connect: (address: string, code: string, device: string) => Promise<unknown>
}) {
  const [address, setAddress] = useState(known)
  const [code, setCode] = useState('')
  const [wrong, setWrong] = useState<{ field: 'address' | 'code'; message: string } | null>(null)
  const [connecting, setConnecting] = useState(false)
  useChanged({ address, code })
  const form = useRef<HTMLFormElement>(null)
  const focus = (field: string) => (
    form.current?.querySelector<HTMLInputElement>(`[data-field="${field}"] input`)?.focus())

  // With the address already there, the code is the only thing left to type.
  useEffect(() => { focus(known ? 'code' : 'address') }, [known])

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (connecting) return
    setWrong(null)
    setConnecting(true)
    try {
      await connect(address, code, deviceName())
    } catch (error) {
      const field = error instanceof PairError && error.kind === 'code' ? 'code' : 'address'
      setWrong({ field, message: (error as Error).message || t('pairing.failed') })
      focus(field)
    } finally {
      setConnecting(false)
    }
  }

  return (
    <form className="form" ref={form} onSubmit={submit}>
      <Field
        label={t('budgets.addressLabel')}
        name="address"
        hint={t('budgets.addressHint')}
        error={wrong?.field === 'address' ? wrong.message : undefined}
      >
        {(control) => (
          <Input
            {...control}
            className="code"
            placeholder="192.168.1.50:8321"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            inputMode="url"
            value={address}
            onChange={(event) => setAddress(event.target.value)}
          />
        )}
      </Field>
      <Field
        label={t('budgets.codeLabel')}
        name="code"
        hint={t('budgets.codeHint')}
        error={wrong?.field === 'code' ? wrong.message : undefined}
      >
        {(control) => (
          <Input
            {...control}
            className="code pair-code"
            placeholder="ABCD-EFGH"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        )}
      </Field>
      <Button type="submit" variant="primary" size="lg" block loading={connecting}>
        {connecting ? t('budgets.connecting') : t('budgets.connect')}
      </Button>
    </form>
  )
}

export const connectNew = async (address: string, code: string, device: string) => (
  setActiveBudget((await pairBudget(address, code, device)).key))

export function AddBudgetSheet({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title={t('budgets.addTitle')} onClose={onClose}>
      <PairForm connect={connectNew} />
    </Dialog>
  )
}

type Paired = Awaited<ReturnType<typeof requestPairing>>

/** For a budget this device holds and has no valid code for: it was here before
    there were codes, or its own was revoked. The code goes to what is already
    here, so nothing of it is lost. */
export function AttachCodeSheet({ budget, onClose }: { budget: Budget; onClose: () => void }) {
  const [other, setOther] = useState<Paired | null>(null)
  if (other) return <AnotherBudget budget={budget} paired={other} onClose={onClose} />
  return (
    <Dialog title={t('budgets.enterCodeTitle')} onClose={onClose}>
      <div className="form">
        <p className="prose">{t(budget.revoked ? 'budgets.revokedIntro' : 'budgets.noCodeIntro')}</p>
        <PairForm
          address={shownBaseUrl(budget.base_url)}
          connect={async (address, code, device) => {
            const paired = await requestPairing(address, code, device)
            if (opensAnother(budget, paired)) return setOther(paired)
            await attachPaired(budget, paired)
            reload()
          }}
        />
      </div>
    </Dialog>
  )
}

/** The code opens another budget than the one here. Usually just that: somebody
    was let into a second one. But it is also what a household gets when the
    server's disk is gone and a new budget was made, and then this device holds
    the only copy of everything. */
function AnotherBudget({ budget, paired, onClose }: {
  budget: Budget
  paired: Paired
  onClose: () => void
}) {
  const { saving, once } = useForm()
  const names = { other: paired.name, name: budget.name }
  return (
    <Dialog title={t('budgets.another.title')} onClose={onClose}>
      <div className="form">
        <p className="prose">{t('budgets.another.body', names)}</p>
        <div>
          <Button
            variant="primary"
            block
            disabled={saving}
            onClick={() => once(async () => setActiveBudget((await addPaired(paired)).key))}
          >
            {t('budgets.another.add')}
          </Button>
          <p className="field-hint">{t('budgets.another.addHint', names)}</p>
        </div>
        <div>
          <Button
            block
            disabled={saving}
            onClick={() => once(async () => {
              await attachPaired(budget, paired)
              reload()
            })}
          >
            {t('budgets.another.fill')}
          </Button>
          <p className="field-hint">{t('budgets.another.fillHint', names)}</p>
        </div>
      </div>
    </Dialog>
  )
}
