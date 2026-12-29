import { useEffect, useRef, useState, type ComponentType } from 'react'
import { APP_NAME } from './core/config.js'
import { t } from './core/i18n.js'
import { Boundary } from './components/Boundary'
import { Icon, type IconName } from './components/Icon'
import { connectionWords, StatusLamp } from './components/StatusLamp'
import { ToastDock } from './components/ToastDock'
import { BudgetSwitcher } from './screens/BudgetSwitcher'
import { ConnectionSheet } from './screens/ConnectionSheet'
import { EntryScreen } from './screens/Entry'
import { HelpScreen } from './screens/Help'
import { InvestScreen } from './screens/Invest'
import { LedgerScreen } from './screens/Ledger'
import { Mark } from './screens/Onboarding'
import { SettingsScreen } from './screens/Settings'
import { StatsScreen } from './screens/Stats'
import { useBudget } from './state/budget'
import { useConnection } from './state/connection'
import { useRoute, type Route } from './state/route'

const SCREENS: Record<Route, ComponentType> = {
  add: EntryScreen,
  movements: LedgerScreen,
  stats: StatsScreen,
  investments: InvestScreen,
  settings: SettingsScreen,
  help: HelpScreen,
}

const NAV: { route: Route; icon: IconName; short?: string }[] = [
  { route: 'add', icon: 'plus' },
  { route: 'movements', icon: 'ledger' },
  { route: 'stats', icon: 'stats', short: 'nav.stats.short' },
  { route: 'investments', icon: 'wallet', short: 'nav.investments.short' },
  { route: 'settings', icon: 'sliders' },
]

export function App() {
  const budget = useBudget()
  const connection = useConnection()
  const route = useRoute()
  const [open, setOpen] = useState<'budgets' | 'connection' | null>(null)
  const main = useRef<HTMLElement>(null)
  const words = connectionWords(connection)

  // A new screen starts at the top, and is where the keyboard and a screen
  // reader go on from. Not the first one: nobody has gone anywhere yet.
  const first = useRef(true)
  useEffect(() => {
    document.title = `${t(`nav.${route}`)} · ${APP_NAME}`
    if (first.current) {
      first.current = false
      return
    }
    window.scrollTo(0, 0)
    main.current?.focus({ preventScroll: true })
  }, [route])

  // With Alt, because a figure by itself is an amount being typed.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return
      const item = NAV[Number(event.code.replace('Digit', '')) - 1]
      if (!item || document.querySelector('dialog[open]')) return
      event.preventDefault()
      location.hash = `#/${item.route}`
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const Screen = SCREENS[route]
  const link = (to: Route) => ({
    href: `#/${to}`,
    'aria-current': route === to ? 'page' as const : undefined,
  })

  return (
    <div className="app-shell">
      <a className="skip" href="#main" onClick={(event) => {
        event.preventDefault() // the address is the router's
        main.current?.focus()
      }}
      >
        {t('nav.skip')}
      </a>
      <header className="counter-head">
        <button
          type="button"
          className="counter-head__budget"
          aria-haspopup="dialog"
          aria-label={t('app.switchBudget', { name: budget.name || t('app.defaultBudgetName') })}
          onClick={() => setOpen('budgets')}
        >
          <Mark />
          <span className="counter-head__words">
            <span className="counter-head__name">{budget.name || t('app.defaultBudgetName')}</span>
            <span className="counter-head__role">{t(`role.${budget.role || 'editor'}`)}</span>
          </span>
          <Icon name="chevron-down" size={14} />
        </button>
        <button
          type="button"
          className="counter-head__status"
          aria-haspopup="dialog"
          aria-label={`${words}. ${t(`sync.${connection.rung}.says`)}`}
          onClick={() => setOpen('connection')}
        >
          <StatusLamp rung={connection.rung} says={words} />
        </button>
      </header>

      <nav className="rail" aria-label={t('nav.label')}>
        <ul>
          {NAV.map(({ route: to, icon }, index) => (
            <li key={to}>
              {/* The rail is only icons on a tablet, so the name is on the link
                  as well as beside it. */}
              <a
                className="rail__item"
                {...link(to)}
                aria-label={t(`nav.${to}`)}
                aria-keyshortcuts={`Alt+${index + 1}`}
                title={`${t(`nav.${to}`)} (Alt+${index + 1})`}
              >
                <Icon name={icon} size={19} />
                <span className="rail__label" aria-hidden>{t(`nav.${to}`)}</span>
                <span className="rail__key code" aria-hidden>Alt {index + 1}</span>
              </a>
            </li>
          ))}
        </ul>
        <div className="rail__foot">
          <a className="rail__item" {...link('help')} aria-label={t('nav.help')} title={t('nav.help')}>
            <Icon name="help" size={19} />
            <span className="rail__label" aria-hidden>{t('nav.help')}</span>
          </a>
        </div>
      </nav>

      <main className="main" id="main" ref={main} tabIndex={-1}>
        <Boundary key={route}><Screen /></Boundary>
      </main>

      <nav className="tabs" aria-label={t('nav.label')}>
        {NAV.map(({ route: to, icon, short }) => (
          <a key={to} className="tabs__item" {...link(to)}>
            <Icon name={icon} size={20} />
            <span>{t(short ?? `nav.${to}`)}</span>
          </a>
        ))}
      </nav>

      {open === 'budgets' ? <BudgetSwitcher onClose={() => setOpen(null)} /> : null}
      {open === 'connection' ? <ConnectionSheet onClose={() => setOpen(null)} /> : null}
      <ToastDock />
    </div>
  )
}
