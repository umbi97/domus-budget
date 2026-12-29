import { useMemo } from 'react'
import { bucketLabel, gridBetween } from '../core/buckets.js'
import { t } from '../core/i18n.js'
import { valueSeries } from '../core/portfolio.js'
import { formatMoney, todayIso } from '../core/util.js'
import { ChartPanel, LineChart } from '../components/charts'
import { signed } from '../lib/labels'
import { useReplica } from '../state/replica'
import type { Asset } from '../state/types'

interface Bucket {
  key: string
  valueCents: number
  netContributedCents: number
  totalReturnCents: number
  incomplete: boolean
}

/** What it was worth, against what was paid in. The history of a portfolio is as
    long as it has one: it starts at the first operation, or the first price. */
export function ValueOverTime({ assets, person = '' }: { assets: Asset[]; person?: string }) {
  const { investment_transactions: operations, valuations } = useReplica()
  const { series, labels } = useMemo(() => {
    const ids = new Set(assets.filter((one) => !person || one.user_id === person).map((one) => one.id))
    const today = todayIso()
    const from = [...operations, ...valuations]
      .filter((one) => ids.has(one.asset_id) && one.date <= today)
      .reduce((first, one) => (one.date < first ? one.date : first), today)
    const { keys, granularity } = gridBetween(from, today)
    const years = from.slice(0, 4) !== today.slice(0, 4)
    return {
      series: valueSeries(assets, operations, valuations, keys, granularity, { userId: person }) as Bucket[],
      labels: keys.map((key: string) => bucketLabel(key, granularity, years)),
    }
  }, [assets, operations, valuations, person])
  if (series.length < 2) return null

  const value = { name: t('investments.series.value'), color: 'var(--cyan)' }
  const paidIn = { name: t('investments.series.contributed'), color: 'var(--ink-3)', dashed: true }
  return (
    <ChartPanel
      title={t('investments.overTime')}
      keys={[value, paidIn]}
      table={{
        head: [t('stats.col.period'), value.name, paidIn.name, t('investments.gain')],
        rows: series.map((bucket, index) => [
          labels[index], formatMoney(bucket.valueCents), formatMoney(bucket.netContributedCents),
          signed(bucket.totalReturnCents),
        ]),
      }}
    >
      <LineChart
        labels={labels}
        lines={[
          { ...paidIn, id: 'paid', values: series.map((bucket) => bucket.netContributedCents) },
          { ...value, id: 'value', filled: true, values: series.map((bucket) => bucket.valueCents) },
        ]}
        format={formatMoney}
        unfinished={series[series.length - 1].incomplete}
        says={t('investments.overTime')}
        more={(index) => [{ name: t('investments.gain'), value: signed(series[index].totalReturnCents) }]}
      />
    </ChartPanel>
  )
}
