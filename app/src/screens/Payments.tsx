import { useMemo, useState, type ReactNode } from 'react'
import { formatAmountInput } from '../core/formula.js'
import { getCurrency, getLocale, t } from '../core/i18n.js'
import { recall, type Finding } from '../core/importing.js'
import { lookAlikes, noteOf, proposal, type Payment } from '../core/notice.js'
import { formatDateLong, formatMoney } from '../core/util.js'
import { Button, Dialog } from '../components/ui'
import { TransactionForm } from '../forms/Transaction'
import { useFile } from '../lib/file'
import { describe, type Entry } from '../lib/labels'
import { when } from '../lib/when'
import { useAway } from '../state/connection'
import { placeNow } from '../state/imports'
import { canTakeKept, later, settle, takeKept, usePayments, useShortcut } from '../state/inbox'
import { save, useReplica } from '../state/replica'
import { toast } from '../state/toast'

/* Payments this phone was notified of. Each waits here until somebody says
   whether it goes in the ledger: nothing is ever recorded by itself. */

interface Offer {
  payment: Payment
  /** What its entry would be, as far as the ledger tells. */
  entry: ReturnType<typeof proposal>
  /** An entry that may well be this payment already. */
  like?: string
}

function useOffers(putOff: boolean): Offer[] {
  const replica = useReplica()
  const payments = usePayments()
  return useMemo(() => {
    const mine = payments.filter((one) => one.later === putOff)
    if (!mine.length) return []
    const memory = recall(replica.transactions)
    const found: Map<string, Finding> = lookAlikes(mine, replica, getCurrency())
    return mine.map((payment) => {
      const { table, row } = found.get(payment.id) ?? {}
      return {
        payment,
        entry: proposal(payment, memory, (place) => placeNow(place, replica)),
        like: row && describe({ table, row } as Entry, replica),
      }
    })
  }, [payments, replica, putOff])
}

/* --- in words ---------------------------------------------------------------- */

const money = (cents: number, currency: string) => (
  currency === getCurrency() ? formatMoney(cents)
    : new Intl.NumberFormat(getLocale(), { style: 'currency', currency, currencyDisplay: 'code' })
      .format(cents / 100))

const amountOf = ({ cents, currency }: Payment) => (
  cents === null ? t('payments.noAmount') : money(cents, currency))

const nameOf = ({ entry, payment }: Offer) => entry.name || payment.shop || t('payments.unnamed')

const factsOf = ({ day, time, card, refund, notices }: Payment) => [
  refund && t('add.refund'),
  time ? when(`${day}T${time}`) : formatDateLong(day),
  card && t('payments.card', { digits: card }),
  notices.length > 1 && t('payments.notified', { count: notices.length }),
].filter(Boolean).join(' · ')

function What({ offer, title }: { offer: Offer; title?: string }) {
  const { payment, like } = offer
  return (
    <div className="payment__text">
      {title ? <h2 className="notice__title">{title}</h2> : null}
      <p className="payment__what">
        <strong>{nameOf(offer)}</strong>
        <strong className={payment.cents === null ? undefined : 'amount'}>{amountOf(payment)}</strong>
      </p>
      <p className="payment__facts">{factsOf(payment)}</p>
      {like ? <p className="payment__facts">{t('import.looksLike', { entry: like })}</p> : null}
      {/* With something missing, what the bank wrote is the only way to tell. */}
      {payment.exact ? null : <p className="payment__said">{payment.said}</p>}
    </div>
  )
}

function dismiss(payment: Payment) {
  const back = settle(payment)
  toast(t('payments.leftOut'), 'ok', { label: t('common.undo'), fn: back })
}

/* --- on top of the screen ------------------------------------------------------ */

/** The payment nobody has been asked about yet. One at a time, so that it never
    takes the place of what somebody has opened the app for. */
export function NewPayment() {
  const offers = useOffers(false)
  const [entering, setEntering] = useState<Offer | null>(null)
  const [offer] = offers
  const title = t('payments.new', { count: offers.length })
  return (
    <>
      {/* There before there is anything to say, or nobody hears of one that
          arrives while the screen is open. */}
      <p className="sr-only" role="status">
        {offer ? [title, nameOf(offer), amountOf(offer.payment)].join(', ') : null}
      </p>
      {offer ? (
        <section className="notice payment">
          <What offer={offer} title={title} />
          <div className="payment__acts">
            <Button variant={offer.like ? 'default' : 'primary'} onClick={() => setEntering(offer)}>
              {t('payments.add')}
            </Button>
            <Button
              onClick={() => {
                later(offer.payment)
                toast(t('payments.putOff'))
              }}
            >
              {t('payments.later')}
            </Button>
            <Button onClick={() => dismiss(offer.payment)}>{t('payments.leaveOut')}</Button>
          </div>
        </section>
      ) : null}
      {entering ? <PaymentSheet offer={entering} onClose={() => setEntering(null)} /> : null}
    </>
  )
}

/* --- the ones put off ---------------------------------------------------------- */

const SHOWN = 3

export function WaitingPayments() {
  const offers = useOffers(true)
  const [all, setAll] = useState(false)
  const [entering, setEntering] = useState<Offer | null>(null)
  const more = offers.length - SHOWN
  return (
    <>
      {offers.length ? (
        <section className="notice notice--list">
          <h2 className="notice__title">{t('payments.waiting', { count: offers.length })}</h2>
          <ul>
            {(all ? offers : offers.slice(0, SHOWN)).map((offer) => (
              <li key={offer.payment.id}>
                <What offer={offer} />
                <div className="picks">
                  <Button size="sm" onClick={() => setEntering(offer)}>{t('payments.add')}</Button>
                  <Button size="sm" variant="quiet" onClick={() => dismiss(offer.payment)}>
                    {t('payments.leaveOut')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          {more > 0 && !all ? (
            <button type="button" className="link" onClick={() => setAll(true)}>
              {t('payments.more', { count: more })}
            </button>
          ) : null}
        </section>
      ) : null}
      {entering ? <PaymentSheet offer={entering} onClose={() => setEntering(null)} /> : null}
    </>
  )
}

/* --- the ones still on the phone ------------------------------------------------ */

/** What the shortcut could not hand in, from the file it writes: DOMUS cannot look
    by itself. Said where it is seen if the server does not answer, and otherwise
    further down: one can have been left behind since. */
export function useKeptPayments(): { input?: ReactNode; above?: ReactNode; below?: ReactNode } {
  const shortcut = useShortcut()
  const away = useAway()
  const { input, choose } = useFile('.txt,text/plain', async (file) => {
    const found = await takeKept(file).catch(() => null)
    if (!found) toast(t('payments.kept.wrongFile'), 'err')
    else if (!found.fresh) toast(t(found.all ? 'payments.kept.nothingNew' : 'payments.kept.none'))
    else {
      toast(t('payments.kept.found', { count: found.fresh }))
      window.scrollTo(0, 0)
    }
  })
  if (!shortcut || !canTakeKept) return {}
  const line = (
    <p className="kept">
      {t(away ? 'payments.kept.away' : 'payments.kept.missing')}
      {' '}
      <button type="button" className="link" onClick={choose}>{t('payments.kept.take')}</button>
    </p>
  )
  return { input, [away ? 'above' : 'below']: line }
}

/* --- its entry ------------------------------------------------------------------ */

/** The same form as any entry, filled in. What was being typed on the slip is not
    touched, and closing this leaves the payment where it was. */
function PaymentSheet({ offer, onClose }: { offer: Offer; onClose: () => void }) {
  const { payment, entry, like } = offer
  const { cents, currency } = payment
  const foreign = cents !== null && currency !== getCurrency() ? money(cents, currency) : undefined
  const [draft] = useState(() => ({
    kind: entry.kind,
    amount: cents === null || foreign ? '' : formatAmountInput(cents),
    date: payment.day,
    subject: entry.name,
    filing: entry.category ? {
      category: entry.category,
      category_id: entry.category_id,
      subcategory: entry.subcategory,
      subcategory_id: entry.subcategory_id,
    } : undefined,
  }))
  return (
    <Dialog title={t('payments.enter')} onClose={onClose}>
      <div className="stack">
        {like ? <p className="notice">{t('import.looksLike', { entry: like })}</p> : null}
        <figure className="payment__bank">
          <figcaption className="legend">{t('payments.bankSays')}</figcaption>
          <blockquote>{payment.said}</blockquote>
        </figure>
        {foreign ? <p className="prose">{t('payments.foreign', { amount: foreign, own: getCurrency() })}</p> : null}
        <TransactionForm
          draft={draft}
          record={(values) => save('transactions', {
            ...values,
            // What the bank calls the shop: how the next payment there is known.
            description: values.description || noteOf(payment, values.subject, foreign),
          }, null, payment.id)}
          onSaved={(message) => {
            settle(payment)
            toast(message)
            onClose()
          }}
        />
      </div>
    </Dialog>
  )
}
