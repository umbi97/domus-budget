import { useState } from 'react'
import { getLocale, t } from '../core/i18n.js'
import { syncNow } from '../core/sync.js'
import { formatDateLong } from '../core/util.js'
import { Button, Dialog, Stamp } from '../components/ui'
import { StatusLamp } from '../components/StatusLamp'
import { AttachCodeSheet } from '../forms/Pair'
import { describe, type Entry } from '../lib/labels'
import { useBudget } from '../state/budget'
import { useConnection, type Rung } from '../state/connection'
import { useReplica } from '../state/replica'
import type { Replica, TableName } from '../state/types'
import { RefusedList } from './Refused'

/* Naming the whole ladder is what makes one rung of it readable: where a change
   is now, and what happens to it next. */
const LADDER: Rung[] = ['offline', 'waiting', 'syncing', 'synced']
const AWAY = new Set<Rung>(['offline', 'unreachable', 'idle', 'code', 'revoked'])
const SHOWN = 6

const time = new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' })

export function since(iso: string | null): string {
  if (!iso) return t('sync.never')
  const at = new Date(iso)
  const day = [at.getFullYear(), at.getMonth() + 1, at.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
  const sameDay = at.toDateString() === new Date().toDateString()
  return `${sameDay ? t('common.today') : formatDateLong(day)}, ${time.format(at)}`
}

function waitingEntries(replica: Replica): Entry[] {
  return (Object.keys(replica) as TableName[]).flatMap((table) => (
    (replica[table] as { _pending?: number; _conflict?: string }[])
      .filter((row) => row._pending && !row._conflict)
      .map((row) => ({ table, row }) as unknown as Entry)))
}

export function ConnectionSheet({ onClose }: { onClose: () => void }) {
  const budget = useBudget()
  const replica = useReplica()
  const connection = useConnection()
  const [entering, setEntering] = useState(false)
  const [asking, setAsking] = useState(false)
  const { rung, pending, refused, syncedAt } = connection
  const waiting = waitingEntries(replica)
  const needsCode = rung === 'code' || rung === 'revoked'
  const step = AWAY.has(rung) ? 'offline' : rung === 'refused' ? 'synced' : rung

  const syncAgain = async () => {
    setAsking(true)
    await syncNow()
    setAsking(false)
  }

  return (
    <Dialog
      title={t('sync.title')}
      onClose={onClose}
      footer={needsCode ? (
        <Button variant="primary" block icon="key" onClick={() => setEntering(true)}>
          {t('budgets.enterCode')}
        </Button>
      ) : (
        <Button variant="primary" block icon="sync" loading={asking} onClick={syncAgain}>
          {t('settings.sync.now')}
        </Button>
      )}
    >
      <div className="stack">
        <section className="panel panel--pad">
          <StatusLamp rung={rung} />
          <p className="prose">{t(`sync.${rung}.says`)}</p>
          <dl className="facts">
            <dt className="legend">{t('sync.server')}</dt>
            <dd className="code">{new URL(budget.base_url).host}</dd>
            <dt className="legend">{t('sync.last')}</dt>
            <dd>{since(syncedAt)}</dd>
          </dl>
        </section>

        {refused ? (
          <section className="stack stack--close">
            <h3 className="legend legend--alert">{t('refused.title')}</h3>
            <RefusedList />
          </section>
        ) : null}

        {pending ? (
          <section className="stack stack--close">
            <h3 className="legend">{t('sync.waitingList', { count: pending })}</h3>
            {waiting.length ? (
              <ul className="sheet">
                {waiting.slice(0, SHOWN).map((entry) => (
                  <li key={`${entry.table}:${entry.row.id}`} className="line">{describe(entry, replica)}</li>
                ))}
                {waiting.length > SHOWN ? (
                  <li className="line quiet">{t('sync.waitingMore', { count: waiting.length - SHOWN })}</li>
                ) : null}
              </ul>
            ) : null}
          </section>
        ) : null}

        <section>
          <h3 className="legend">{t('sync.ladder')}</h3>
          <ol>
            {LADDER.map((one, index) => (
              <li key={one} className="ladder__rung" aria-current={one === step ? 'step' : undefined}>
                <span className="code">{index + 1}</span>
                <span>
                  <span className="ladder__name">
                    <StatusLamp rung={one} />
                    {one === step ? <Stamp>{t('sync.now')}</Stamp> : null}
                  </span>
                  <span className="field-hint">{t(`sync.${one}.says`)}</span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      </div>
      {entering ? <AttachCodeSheet budget={budget} onClose={() => setEntering(false)} /> : null}
    </Dialog>
  )
}
