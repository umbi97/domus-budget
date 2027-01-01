import { useEffect, useState, type ReactNode } from 'react'
import { APP_VERSION, REPO_URL, SUPPORT_URL } from '../core/config.js'
import { deviceId, getMeta } from '../core/db.js'
import { exportBudget } from '../core/export.js'
import { CURRENCIES, getCurrency, getLanguage, LANGUAGES, setCurrency, setLanguage, t } from '../core/i18n.js'
import { sizeOf } from '../core/kinds.js'
import { frequencyLabel, nextOccurrence } from '../core/recurring.js'
import { syncNow } from '../core/sync.js'
import { formatDate, formatMoney, todayIso } from '../core/util.js'
import type { IconName } from '../components/Icon'
import { RowLine } from '../components/RowLine'
import { StatusLamp } from '../components/StatusLamp'
import {
  Button, Dialog, EmptyState, Field, Glyph, IconButton, Input, MemberMark, Panel, ReadOnlyNote, RowStatus,
  Segmented, Select, Stamp,
} from '../components/ui'
import { CategorySheet } from '../forms/Category'
import { EntryEditor } from '../forms/EntryEditor'
import { AttachCodeSheet } from '../forms/Pair'
import { isExpiring } from '../forms/Recurrence'
import { useForm } from '../forms/useForm'
import { download } from '../lib/download'
import { recurrenceTitle, recurrenceType } from '../lib/labels'
import { when } from '../lib/when'
import { useBudget, useCanEdit } from '../state/budget'
import { useConnection } from '../state/connection'
import { put, save, useReplica } from '../state/replica'
import { setTheme, useTheme, type Theme } from '../state/theme'
import { toast } from '../state/toast'
import type { Member, Recurrence, Tables } from '../state/types'
import { BudgetSwitcher } from './BudgetSwitcher'
import { ConnectionSheet } from './ConnectionSheet'
import { PaymentSettings } from './PaymentSettings'

const SECTIONS = {
  members: { icon: 'people', label: 'settings.section.members', Body: Members },
  categories: { icon: 'tag', label: 'settings.categories.title', Body: Categories },
  repetitions: { icon: 'repeat', label: 'settings.recurrences.title', Body: Repetitions },
  device: { icon: 'phone', label: 'settings.section.device', Body: ThisDevice },
  budget: { icon: 'server', label: 'settings.budget.title', Body: BudgetAndSync },
  about: { icon: 'help', label: 'settings.section.about', Body: About },
} satisfies Record<string, { icon: IconName; label: string; Body: () => ReactNode }>
type Section = keyof typeof SECTIONS

const kept: { section: Section } = { section: 'members' }

export function SettingsScreen() {
  const editable = useCanEdit()
  const [section, setSection] = useState(kept.section)
  useEffect(() => { kept.section = section })
  const { Body } = SECTIONS[section]
  return (
    <div className="page page--narrow">
      <div className="page-head">
        <h1 className="page-title">{t('nav.settings')}</h1>
        <a className="link" href="#/help">{t('settings.help.open')}</a>
      </div>
      {editable ? null : <ReadOnlyNote />}
      <Segmented
        wrap
        label={t('settings.sections')}
        options={(Object.keys(SECTIONS) as Section[]).map((value) => (
          { value, label: t(SECTIONS[value].label), icon: SECTIONS[value].icon }))}
        value={section}
        onChange={setSection}
      />
      <Body />
    </div>
  )
}

const Add = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className="link" onClick={onClick}>{label}</button>
)

/* --- members -------------------------------------------------------------- */

function Members() {
  const { users, transactions } = useReplica()
  const editable = useCanEdit()
  const [open, setOpen] = useState<Member | 'new' | null>(null)
  const entries = (id: string) => (
    transactions.filter((row) => row.shares.some((share) => share.user_id === id)).length)
  return (
    <>
      <Panel
        title={t('settings.members.title')}
        action={editable ? <Add label={t('settings.members.add')} onClick={() => setOpen('new')} /> : null}
      >
        {users.length ? (
          <ul>
            {users.map((user) => (
              <li key={user.id}>
                <RowLine
                  glyph={<MemberMark id={user.id} size="lg" />}
                  title={user.name}
                  marks={<RowStatus row={user} />}
                  sub={t('settings.categories.entries', { count: entries(user.id) })}
                  onOpen={editable ? () => setOpen(user) : undefined}
                />
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            title={t('settings.members.none')}
            says={editable ? t('settings.members.empty') : undefined}
            action={editable
              ? <Button variant="primary" icon="plus" onClick={() => setOpen('new')}>{t('settings.members.add')}</Button>
              : undefined}
            rows={2}
          />
        )}
      </Panel>
      <p className="prose quiet">{t('settings.members.says')}</p>
      {open ? <MemberSheet member={open === 'new' ? undefined : open} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

function MemberSheet({ member, onClose }: { member?: Member; onClose: () => void }) {
  const [name, setName] = useState(member?.name ?? '')
  const { root, errors, passes, saving, once, changed } = useForm({ name })
  const submit = () => once(async () => {
    const named = name.trim()
    if (!passes([['name', !!named, t('settings.members.nameEmpty')]])) return
    await save('users', { name: named }, member)
    toast(member ? t('settings.members.renamed') : t('settings.members.added', { name: named }))
    onClose()
  })
  return (
    <Dialog
      title={t(member ? 'settings.members.edit' : 'settings.members.add')}
      onClose={onClose}
      changed={changed}
      footer={(
        <Button variant="primary" block icon="check" loading={saving} onClick={submit}>{t('common.save')}</Button>
      )}
    >
      <div className="form" ref={root}>
        <Field label={t('common.name')} name="name" error={errors.name}>
          {(control) => (
            <Input
              {...control}
              value={name}
              onChange={(event) => setName(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') submit() }}
            />
          )}
        </Field>
      </div>
    </Dialog>
  )
}

/* --- categories ----------------------------------------------------------- */

function Categories() {
  const { categories } = useReplica()
  const editable = useCanEdit()
  const [open, setOpen] = useState<Tables['categories'] | 'new' | null>(null)
  // Before the first sync these are the starting set, not anybody's yet.
  const synced = categories.length > 0 && categories.every((one) => one.id !== null)
  const rows = categories as Tables['categories'][]

  // The two places are exchanged, and nothing else is numbered again: two
  // devices reordering different ends of the list do not undo each other.
  const swap = (one: Tables['categories'], other: Tables['categories']) => put(
    'categories', { ...one, sort_order: other.sort_order }, { ...other, sort_order: one.sort_order },
  )
  return (
    <>
      <Panel
        title={t('settings.categories.title')}
        action={editable && synced
          ? <Add label={t('settings.categories.add')} onClick={() => setOpen('new')} /> : null}
      >
        <ul>
          {rows.map((row, index) => (
            <li key={row.id ?? row.name} className="managed">
              <RowLine
                glyph={<Glyph icon={row.icon} />}
                title={row.name}
                marks={<RowStatus row={row} />}
                sub={(
                  <span className="row__text">
                    {row.subcategories.join(' · ') || t('settings.categories.count', { count: 0 })}
                  </span>
                )}
                onOpen={editable && synced ? () => setOpen(row) : undefined}
              />
              {editable && synced ? (
                <span className="managed__acts">
                  <IconButton
                    icon="arrow-up"
                    size={15}
                    label={t('settings.categories.moveUp', { name: row.name })}
                    disabled={!index}
                    onClick={() => swap(row, rows[index - 1])}
                  />
                  <IconButton
                    icon="arrow-down"
                    size={15}
                    label={t('settings.categories.moveDown', { name: row.name })}
                    disabled={index === rows.length - 1}
                    onClick={() => swap(row, rows[index + 1])}
                  />
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      </Panel>
      <p className="prose quiet">{t(synced ? 'settings.categories.hint' : 'settings.categories.notSynced')}</p>
      {open ? <CategorySheet category={open === 'new' ? undefined : open} onClose={() => setOpen(null)} /> : null}
    </>
  )
}

/* --- repetitions ---------------------------------------------------------- */

function Repetitions() {
  const replica = useReplica()
  const [open, setOpen] = useState<Recurrence | null>(null)
  const today = todayIso()
  const rows = replica.recurrences.slice()
    .sort((a, b) => b.active - a.active || a.start_date.localeCompare(b.start_date))
  return (
    <Panel title={t('settings.recurrences.title')}>
      {rows.length ? (
        <ul>
          {rows.map((rec) => {
            const next = rec.active ? nextOccurrence(rec, today) as string | null : null
            const expiring = isExpiring(rec)
            return (
              <li key={rec.id}>
                <RowLine
                  // Spent and paused ones step back, unless they are the ones
                  // waiting for a decision.
                  quiet={!next && !expiring}
                  glyph={<Glyph name="repeat" income={rec.record_type !== 'transaction' || rec.template.direction === 'income'} />}
                  title={recurrenceTitle(rec, replica)}
                  marks={(
                    <>
                      <RowStatus row={rec} />
                      {expiring ? <Stamp tone="red">{t('settings.recurrences.expiring')}</Stamp> : null}
                    </>
                  )}
                  sub={(
                    <span className="row__text">
                      {[
                        recurrenceType(rec),
                        frequencyLabel(rec.frequency),
                        !rec.active ? t('settings.recurrences.paused')
                          : next ? t('settings.recurrences.next', { date: formatDate(next) })
                            : t('settings.recurrences.ended'),
                      ].join(' · ')}
                    </span>
                  )}
                  right={<span className="amount">{formatMoney(sizeOf(rec.template))}</span>}
                  onOpen={() => setOpen(rec)}
                />
              </li>
            )
          })}
        </ul>
      ) : <EmptyState title={t('settings.recurrences.none')} says={t('settings.recurrences.empty')} rows={2} />}
      {open ? <EntryEditor entry={{ table: 'recurrences', row: open }} onClose={() => setOpen(null)} /> : null}
    </Panel>
  )
}

/* --- this device ---------------------------------------------------------- */

const symbolOf = (code: string) => new Intl.NumberFormat(undefined, {
  style: 'currency', currency: code, maximumFractionDigits: 0,
}).formatToParts(0).find((part) => part.type === 'currency')?.value ?? code

function ThisDevice() {
  return (
    <>
      <Device />
      <PaymentSettings />
    </>
  )
}

/** Kept in this browser and sent nowhere, so somebody who may only read a
    budget can still change all of it. */
function Device() {
  const theme = useTheme()
  return (
    <Panel title={t('settings.section.device')} bodyClassName="panel--pad stack">
      <p className="prose quiet">{t('settings.appearance.hint')}</p>
      <Field label={t('settings.theme.label')}>
        <Segmented
          options={([['system', 'sliders'], ['light', 'sun'], ['dark', 'moon']] as [Theme, IconName][])
            .map(([value, icon]) => ({ value, icon, label: t(`settings.theme.${value}`) }))}
          value={theme}
          onChange={setTheme}
        />
      </Field>
      <Field label={t('settings.language.label')}>
        <Segmented
          options={LANGUAGES.map(({ code, label }) => ({ value: code, label }))}
          value={getLanguage()}
          onChange={setLanguage}
        />
      </Field>
      <Field label={t('settings.currency.label')} hint={t('settings.currency.hint')}>
        {(control) => (
          <Select {...control} value={getCurrency()} onChange={(event) => setCurrency(event.target.value)}>
            {/* The code as well: "$" by itself does not say which dollar. */}
            {CURRENCIES.map((code) => <option key={code} value={code}>{code} · {symbolOf(code)}</option>)}
          </Select>
        )}
      </Field>
    </Panel>
  )
}

/* --- the budget and its server -------------------------------------------- */

function BudgetAndSync() {
  const budget = useBudget()
  const { rung, syncedAt } = useConnection()
  const [open, setOpen] = useState<'switch' | 'code' | 'connection' | null>(null)
  const [busy, setBusy] = useState(false)
  const [device, setDevice] = useState({ id: '', seq: 0 })
  useEffect(() => {
    Promise.all([deviceId(), getMeta('last_seq', 0)]).then(([id, seq]) => setDevice({ id, seq }))
  }, [syncedAt])

  const { host } = new URL(budget.base_url)
  const noCode = !budget.token || budget.revoked
  const close = () => setOpen(null)
  return (
    <>
      <Panel title={t('settings.budget.title')} bodyClassName="panel--pad stack">
        <div>
          <p className="check__name">{budget.name || t('app.defaultBudgetName')}</p>
          <p className="prose quiet">
            {t(budget.role === 'editor' ? 'settings.budget.editor' : 'settings.budget.viewer', { host })}
          </p>
        </div>
        {/* Without a code nothing leaves this device. */}
        {noCode ? (
          <p className="notice">{t(budget.revoked ? 'settings.budget.revoked' : 'settings.budget.noCode')}</p>
        ) : null}
        <div className="acts">
          {noCode ? (
            <Button variant="primary" icon="key" onClick={() => setOpen('code')}>
              {t('settings.budget.enterCode')}
            </Button>
          ) : null}
          <Button icon="swap" onClick={() => setOpen('switch')}>{t('settings.budget.switch')}</Button>
        </div>
      </Panel>

      <Panel title={t('settings.sync.title')} bodyClassName="panel--pad stack">
        <div>
          <StatusLamp rung={rung} />
          <p className="prose quiet">{t(`sync.${rung}.says`)}</p>
        </div>
        <dl className="facts">
          <dt className="legend">{t('sync.last')}</dt>
          <dd>{syncedAt ? when(syncedAt) : t('sync.never')}</dd>
          <dt className="legend">{t('settings.sync.device')}</dt>
          <dd className="code">{device.id.slice(0, 8)}</dd>
          <dt className="legend">{t('settings.sync.seq')}</dt>
          <dd className="code">{device.seq}</dd>
        </dl>
        <div className="acts">
          <Button
            icon="sync"
            loading={busy}
            onClick={async () => {
              setBusy(true)
              await syncNow()
              setBusy(false)
            }}
          >
            {t('settings.sync.now')}
          </Button>
          <Button onClick={() => setOpen('connection')}>{t('settings.sync.more')}</Button>
        </div>
      </Panel>

      <Panel title={t('settings.backup.title')} bodyClassName="panel--pad stack">
        <p className="prose quiet">{t('settings.backup.body')}</p>
        <div className="acts">
          <Button icon="download" onClick={exportAll}>{t('settings.backup.export')}</Button>
        </div>
      </Panel>

      {open === 'switch' ? <BudgetSwitcher onClose={close} /> : null}
      {open === 'code' ? <AttachCodeSheet budget={budget} onClose={close} /> : null}
      {open === 'connection' ? <ConnectionSheet onClose={close} /> : null}
    </>
  )
}

async function exportAll() {
  await download(`${t('settings.backup.filename')}-${todayIso()}.json`,
    JSON.stringify(await exportBudget(), null, 2), 'application/json')
}

/* --- about ----------------------------------------------------------------
   The only place the app names anything outside itself. Plain links: a device
   that never follows one never speaks to anybody but its own server.
   -------------------------------------------------------------------------- */

const Outside = ({ href, children }: { href: string; children: ReactNode }) => (
  <a className="btn" href={href} target="_blank" rel="noopener noreferrer">{children}</a>
)

function About() {
  return (
    <Panel title={t('settings.about.title')} bodyClassName="panel--pad stack">
      <p className="prose">{t('settings.about.body')}</p>
      <p className="code">{t('settings.about.version', { version: APP_VERSION })}</p>
      <div className="acts"><Outside href={REPO_URL}>{t('settings.about.repo')}</Outside></div>
      {/* Asking twice would be asking too much: one line, after everything else,
          and none at all in a build that cleared SUPPORT_URL. */}
      {SUPPORT_URL ? (
        <div className="form__danger stack stack--close">
          <p className="prose quiet">{t('settings.about.supportHint')}</p>
          <div className="acts"><Outside href={SUPPORT_URL}>{t('settings.about.support')}</Outside></div>
        </div>
      ) : null}
    </Panel>
  )
}
