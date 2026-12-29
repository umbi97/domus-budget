import { t } from '../core/i18n.js'
import type { Connection, Rung } from '../state/connection'

/* A rung is told apart by how full its lamp is and by its word, never by the
   colour alone. */
const FILL: Record<Rung, 'none' | 'half' | 'full'> = {
  idle: 'none',
  offline: 'none',
  unreachable: 'none',
  code: 'none',
  waiting: 'half',
  syncing: 'half',
  synced: 'full',
  refused: 'full',
  revoked: 'full',
}

export function StatusLamp({ rung, says }: { rung: Rung; says?: string }) {
  return (
    <span className="status" data-state={rung}>
      <span className="status__lamp" data-fill={FILL[rung]} aria-hidden />
      {says ?? t(`sync.${rung}`)}
    </span>
  )
}

/** The rung, and whatever is left over from the others: away from home with an
    entry refused is both, and the second is the one that needs somebody. */
export function connectionWords({ rung, pending, refused, also }: Connection): string {
  return [
    rung === 'waiting' ? t('sync.count.waiting', { count: pending })
      : rung === 'refused' ? t('sync.count.refused', { count: refused })
        : t(`sync.${rung}`),
    also.refused ? t('sync.count.refused', { count: also.refused }) : null,
    also.pending ? t('sync.count.waiting', { count: also.pending }) : null,
  ].filter(Boolean).join(' · ')
}
