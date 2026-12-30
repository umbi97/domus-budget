import { useState, type ReactNode } from 'react'
import { t } from '../core/i18n.js'
import { APP_NAME } from '../core/config.js'
import { Icon, type IconName } from '../components/Icon'
import { Button, Glyph } from '../components/ui'
import { connectNew, PairForm } from '../forms/Pair'

const POINTS: [IconName, string][] = [['offline', 'offline'], ['people', 'shared'], ['lock', 'private']]

/** First run. Whoever holds this phone may never have heard of a server, so the
    first thing said is what the app is, and what is asked for is two things
    they can be told over the phone. */
export function Onboarding() {
  const [started, setStarted] = useState(false)
  return (
    <Alone>
      {started ? (
        <>
          <h1 className="onboard__title">{t('budgets.onboardingTitle')}</h1>
          <p className="prose quiet">{t('budgets.onboardingIntro')}</p>
          <PairForm connect={connectNew} />
          <button type="button" className="back" onClick={() => setStarted(false)}>
            <Icon name="chevron-left" size={14} />
            {t('welcome.back')}
          </button>
        </>
      ) : (
        <>
          <h1 className="onboard__title">{t('welcome.title')}</h1>
          <p className="prose quiet">{t('welcome.body')}</p>
          <ul className="onboard__points">
            {POINTS.map(([icon, point]) => (
              <li key={point}>
                <Glyph name={icon} />
                <span>
                  <span className="onboard__point">{t(`welcome.${point}.title`)}</span>
                  <span className="field-hint">{t(`welcome.${point}.body`)}</span>
                </span>
              </li>
            ))}
          </ul>
          <Button variant="primary" size="lg" block onClick={() => setStarted(true)}>
            {t('welcome.start')}
          </Button>
        </>
      )}
    </Alone>
  )
}

/** Another tab still has the version from before an update, and holds on to the
    database this one needs to change. Once it is gone this page goes on, so
    there is nothing to press. */
export function OpenElsewhere() {
  return (
    <Alone>
      <h1 className="onboard__title">{t('app.elsewhere.title')}</h1>
      <p className="prose" role="status">{t('app.elsewhere.body')}</p>
    </Alone>
  )
}

/** The one slip on screen while there is no budget to show. */
function Alone({ children }: { children: ReactNode }) {
  return (
    <main className="onboard">
      <div className="onboard__slip">
        <header className="onboard__head">
          <Mark />
          <span>
            <span className="onboard__name">{APP_NAME}</span>
            <span className="legend">{t('welcome.tagline')}</span>
          </span>
        </header>
        <div className="slip__perf" />
        <div className="onboard__body">{children}</div>
      </div>
    </main>
  )
}

/** A corner of the slip with the code line along it. */
export function Mark() {
  return <span className="domus-mark" aria-hidden><span /><span /></span>
}
