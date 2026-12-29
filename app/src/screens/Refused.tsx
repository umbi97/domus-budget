import { useEffect, useState } from 'react'
import { conflictRows, discardConflict } from '../core/db.js'
import { t } from '../core/i18n.js'
import { refusalText } from '../core/refusal.js'
import { syncNow } from '../core/sync.js'
import { Button, Confirm } from '../components/ui'
import { EntryEditor, isEditable, type EditableEntry } from '../forms/EntryEditor'
import { useForm } from '../forms/useForm'
import { describe, type Entry } from '../lib/labels'
import { useCanEdit } from '../state/budget'
import { put, refresh, useReplica } from '../state/replica'

/* A refused entry is the one case where the devices of a household disagree and
   nothing will put it right by itself: it is on this device only, and it is not
   sent again. So each is listed with the reason, until somebody corrects it,
   sends it again or gives it up. */

export function RefusedList({ onNone }: { onNone?: () => void }) {
  const replica = useReplica()
  const editable = useCanEdit()
  const { saving, once } = useForm()
  const [entries, setEntries] = useState<Entry[] | null>(null)
  const [correcting, setCorrecting] = useState<EditableEntry | null>(null)
  const [discarding, setDiscarding] = useState<Entry | null>(null)

  // Read apart from the rest: a deletion can be refused as well, and a deleted
  // row is not among the live ones.
  useEffect(() => {
    let wanted = true
    conflictRows().then((rows) => {
      if (!wanted) return
      setEntries(rows as Entry[])
      if (!rows.length) onNone?.()
    })
    return () => { wanted = false }
  }, [replica])

  const settle = async () => {
    await syncNow()
    await refresh()
  }
  const sendAgain = (entry: Entry) => once(async () => {
    await put(entry.table as 'transactions', entry.row as never)
    await settle()
  })
  // Asked first, unlike deleting an entry: there is no way back from this one,
  // because what is given up was never anywhere else.
  const discard = (entry: Entry) => once(async () => {
    await discardConflict(entry.table, entry.row.id)
    setDiscarding(null)
    await settle()
  })

  if (!entries?.length) return null
  return (
    <>
      <p className="prose quiet">{t('refused.intro')}</p>
      <ul className="sheet">
        {entries.map((entry) => {
          const name = describe(entry, replica)
          return (
            <li key={`${entry.table}:${entry.row.id}`} className="refused">
              <p className="refused__title">
                {entry.row.deleted ? t('refused.deletionOf', { name }) : name}
              </p>
              <p className="refused__reason">{refusalText(entry.row._conflict)}</p>
              <div className="picks">
                {editable && !entry.row.deleted && isEditable(entry) ? (
                  <Button size="sm" variant="primary" onClick={() => setCorrecting(entry)}>
                    {t('refused.correct')}
                  </Button>
                ) : null}
                {editable ? (
                  <Button size="sm" disabled={saving} onClick={() => sendAgain(entry)}>
                    {t('refused.retry')}
                  </Button>
                ) : null}
                <Button size="sm" variant="danger" onClick={() => setDiscarding(entry)}>
                  {t('refused.discard')}
                </Button>
              </div>
            </li>
          )
        })}
      </ul>
      {correcting ? (
        <EntryEditor entry={correcting} onClose={() => setCorrecting(null)} onSaved={settle} />
      ) : null}
      {discarding ? (
        <Confirm
          title={t('refused.discardTitle')}
          says={t('refused.discardConfirm', { name: describe(discarding, replica) })}
          action={t('refused.discard')}
          onClose={() => setDiscarding(null)}
          onConfirm={() => discard(discarding)}
        />
      ) : null}
    </>
  )
}
