import { useState } from 'react'
import { filedUnder, reworked } from '../core/categories.js'
import { t } from '../core/i18n.js'
import { Button, Dialog, Field, IconButton, Input } from '../components/ui'
import { put, save, useReplica } from '../state/replica'
import { toast } from '../state/toast'
import type { Category, Recurrence, Tables, Transaction } from '../state/types'
import { IconPicker } from './IconPicker'
import { useForm } from './useForm'

interface Part {
  id?: string
  /** What it is called now; null while it is new. */
  was: string | null
  name: string
}

/** One category with everything in it, changed as a whole and saved once. */
export function CategorySheet({ category, onClose }: { category?: Tables['categories']; onClose: () => void }) {
  const { categories, transactions, recurrences } = useReplica()
  const [name, setName] = useState(category?.name ?? '')
  const [icon, setIcon] = useState(category?.icon ?? '')
  const [parts, setParts] = useState<Part[]>(() => (
    (category?.parts ?? (category?.subcategories ?? []).map((one) => ({ name: one })))
      .map((one) => ({ ...one, was: one.name }))))
  const [adding, setAdding] = useState('')
  const { root, errors, passes, saving, once, changed } = useForm({ name, icon, parts, adding })

  const used = category ? filedUnder(transactions, category) : 0
  const usedPart = ({ was }: Part) => (category && was ? filedUnder(transactions, category, was) : 0)

  const add = () => {
    const part = adding.trim()
    if (!part) return
    if (parts.some((one) => one.name.trim() === part)) {
      toast(t('settings.subcategories.duplicate'), 'err')
      return
    }
    setParts([...parts, { was: null, name: part }])
    setAdding('')
  }

  const submit = () => once(async () => {
    // One typed and not added yet was meant to be there.
    const all = [...parts, ...(adding.trim() ? [{ was: null, name: adding }] : [])]
      .map((one) => ({ ...one, name: one.name.trim() }))
    const named = name.trim()
    if (!passes([
      ['name', !!named, t('settings.categories.nameEmpty')],
      ['name', !categories.some((one) => one.id !== category?.id && one.name === named),
        t('settings.categories.duplicateInline')],
      ['parts', all.every((one) => one.name), t('settings.categories.nameEmpty')],
      ['parts', new Set(all.map((one) => one.name)).size === all.length, t('settings.subcategories.duplicate')],
    ])) return

    if (!category) {
      await save('categories', {
        name: named,
        icon,
        sort_order: Math.max(-1, ...categories.map((one) => one.sort_order)) + 1,
        subcategories: all.map((one) => one.name),
      })
      toast(t('settings.categories.added', { name: named }))
    } else {
      const next = reworked(category, { name: named, icon, parts: all }, transactions, recurrences) as {
        category: Category & { id: string }; transactions: Transaction[]; recurrences: Recurrence[]; count: number
      }
      // The category last: interrupted halfway, its old name is still there to
      // be changed again.
      await put('transactions', ...next.transactions)
      await put('recurrences', ...next.recurrences)
      await put('categories', next.category)
      toast(next.count
        ? t('settings.categories.savedUpdated', { count: next.count }) : t('settings.categories.saved'))
    }
    onClose()
  })

  const remove = async () => {
    onClose()
    await put('categories', { ...category!, deleted: 1 })
    toast(t('settings.categories.deleted'), 'ok', {
      label: t('common.undo'), fn: () => put('categories', { ...category!, deleted: 0 }),
    })
  }

  return (
    <Dialog
      title={category ? category.name : t('settings.categories.new')}
      onClose={onClose}
      changed={changed}
      footer={(
        <Button variant="primary" block icon="check" loading={saving} onClick={submit}>{t('common.save')}</Button>
      )}
    >
      <div className="form" ref={root}>
        <Field label={t('common.name')} name="name" error={errors.name}>
          {(control) => <Input {...control} value={name} onChange={(event) => setName(event.target.value)} />}
        </Field>
        <IconPicker label={t('settings.categories.iconLabel')} value={icon} onChange={setIcon} />
        <Field label={t('settings.subcategories.title')} name="parts" error={errors.parts}>
          <ul className="stack stack--close">
            {parts.map((part, index) => {
              const count = usedPart(part)
              return (
                <li className="pair" key={index}>
                  <Input
                    aria-label={t('settings.subcategories.aria', { name: part.was ?? part.name })}
                    value={part.name}
                    onChange={(event) => setParts(parts.map((one) => (
                      one === part ? { ...one, name: event.target.value } : one)))}
                  />
                  {count ? (
                    <span className="pair__note">{t('settings.categories.entries', { count })}</span>
                  ) : (
                    <IconButton
                      icon="trash"
                      label={t('settings.subcategories.remove', { name: part.name })}
                      onClick={() => setParts(parts.filter((one) => one !== part))}
                    />
                  )}
                </li>
              )
            })}
            <li className="pair">
              <Input
                aria-label={t('settings.subcategories.newAria')}
                placeholder={t('settings.subcategories.newPlaceholder')}
                value={adding}
                onChange={(event) => setAdding(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return
                  event.preventDefault()
                  add()
                }}
              />
              <Button icon="plus" onClick={add}>{t('common.add')}</Button>
            </li>
          </ul>
        </Field>
        {category ? (
          <div className="form__danger">
            <Button variant="danger" size="sm" icon="trash" disabled={used > 0} onClick={remove}>
              {t('settings.categories.delete')}
            </Button>
            {used ? <p className="field-hint">{t('settings.categories.inUseBlocked', { count: used })}</p> : null}
          </div>
        ) : null}
      </div>
    </Dialog>
  )
}
