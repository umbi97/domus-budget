import { useCallback, useEffect, useState } from 'react'
import { listBudgets, pendingCountFor, removeBudget, setActiveBudget } from '../core/db.js'
import { t } from '../core/i18n.js'
import { reload } from '../core/unsaved.js'
import { Icon } from '../components/Icon'
import { Button, Confirm, Dialog, Stamp } from '../components/ui'
import { AddBudgetSheet, AttachCodeSheet } from '../forms/Pair'
import { useBudget } from '../state/budget'
import { abandon } from '../state/inbox'
import { toast } from '../state/toast'
import type { Budget } from '../state/types'

type Listed = Budget & { waiting: number }

/** One device, more than one household. Switching loads the page again: nothing
    of one budget is ever left in sight of another. */
export function BudgetSwitcher({ onClose }: { onClose: () => void }) {
  const current = useBudget()
  const [budgets, setBudgets] = useState<Listed[]>([])
  const [adding, setAdding] = useState(false)
  const [entering, setEntering] = useState<Budget | null>(null)
  const [removing, setRemoving] = useState<Budget | null>(null)

  const read = useCallback(async () => {
    const all = await listBudgets() as Budget[]
    setBudgets(await Promise.all(all.map(async (budget) => (
      { ...budget, waiting: await pendingCountFor(budget.key) }))))
  }, [])
  useEffect(() => { read() }, [read])

  const remove = async (budget: Budget) => {
    abandon(budget)
    await removeBudget(budget.key)
    if (budget.key === current.key) return reload()
    setRemoving(null)
    toast(t('budgets.removed', { name: budget.name }))
    await read()
  }

  return (
    <Dialog
      title={t('budgets.switcherTitle')}
      onClose={onClose}
      footer={<Button block icon="plus" onClick={() => setAdding(true)}>{t('budgets.addTitle')}</Button>}
    >
      <div className="stack">
        <ul className="stack stack--close">
          {budgets.map((budget) => {
            const active = budget.key === current.key
            const noCode = !budget.token || budget.revoked
            return (
              <li key={budget.key} className="budget" aria-current={active || undefined}>
                <button
                  type="button"
                  className="budget__pick"
                  disabled={active}
                  onClick={() => setActiveBudget(budget.key)}
                >
                  <span className="budget__name">
                    {budget.name || t('app.defaultBudgetName')}
                    {active ? <Icon name="check" size={17} strokeWidth={2} /> : null}
                  </span>
                  <span className="code">{new URL(budget.base_url).host}</span>
                  <span className="budget__marks">
                    <Stamp tone={budget.role === 'viewer' ? 'violet' : 'green'}>
                      {t(`role.${budget.role || 'editor'}`)}
                    </Stamp>
                    {!budget.token ? <Stamp tone="red">{t('budgets.codeRequired')}</Stamp>
                      : budget.revoked ? <Stamp tone="red">{t('budgets.accessRevoked')}</Stamp> : null}
                    {budget.waiting ? <Stamp>{t('sync.count.waiting', { count: budget.waiting })}</Stamp> : null}
                  </span>
                </button>
                <div className="budget__acts">
                  {noCode ? (
                    <Button size="sm" icon="key" onClick={() => setEntering(budget)}>{t('budgets.enterCode')}</Button>
                  ) : null}
                  <Button size="sm" variant="quiet" onClick={() => setRemoving(budget)}>{t('budgets.remove')}</Button>
                </div>
              </li>
            )
          })}
        </ul>
        <p className="prose quiet">{t('budgets.switcherNote')}</p>
      </div>
      {adding ? <AddBudgetSheet onClose={() => setAdding(false)} /> : null}
      {entering ? <AttachCodeSheet budget={entering} onClose={() => setEntering(null)} /> : null}
      {removing ? (
        <Confirm
          title={t('budgets.removeTitle')}
          says={t('budgets.removeConfirm', { name: removing.name })}
          action={t('budgets.remove')}
          onClose={() => setRemoving(null)}
          onConfirm={() => remove(removing)}
        />
      ) : null}
    </Dialog>
  )
}
