import { getLocale, t } from '../core/i18n.js'
import { formatDateLong } from '../core/util.js'

const time = new Intl.DateTimeFormat(getLocale(), { hour: '2-digit', minute: '2-digit' })

/** A moment that has been: "Today, 18:40", or its day in full. */
export function when(iso: string): string {
  const at = new Date(iso)
  const day = [at.getFullYear(), at.getMonth() + 1, at.getDate()]
    .map((part) => String(part).padStart(2, '0')).join('-')
  const sameDay = at.toDateString() === new Date().toDateString()
  return `${sameDay ? t('common.today') : formatDateLong(day)}, ${time.format(at)}`
}
