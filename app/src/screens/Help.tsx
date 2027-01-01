import { useEffect, useState } from 'react'
import { FALLBACK_LANG, getLanguage, t } from '../core/i18n.js'
import { Icon } from '../components/Icon'
import { part } from '../state/route'

/* Blocks are data and never markup, so a translation cannot bring any HTML in. */
type Block =
  | { type: 'p' | 'h3' | 'note'; text: string }
  | { type: 'ul' | 'steps'; items: string[] }
interface Section { id: string; title: string; blocks: Block[] }

/* Loaded when it is opened: it is the longest text in the app, and no other
   screen needs it. */
const LOADERS: Record<string, () => Promise<{ default: unknown }>> = {
  en: () => import('../i18n/help.en.js'),
  it: () => import('../i18n/help.it.js'),
}

export function HelpScreen() {
  const [sections, setSections] = useState<Section[] | null>([])
  const [wanted] = useState(part)
  useEffect(() => {
    const load = LOADERS[getLanguage() ?? FALLBACK_LANG]
    // It is on this device with the rest of the app, so failing to load means a
    // broken copy and not a missing network.
    load().then((module) => setSections(module.default as Section[]), () => setSections(null))
  }, [])
  useEffect(() => {
    if (sections?.length && wanted) document.getElementById(wanted)?.scrollIntoView()
  }, [sections, wanted])
  return (
    <div className="page page--narrow">
      <div>
        <h1 className="page-title">{t('nav.help')}</h1>
        <p className="quiet">{t(sections ? 'help.intro' : 'help.unavailable')}</p>
      </div>
      {sections?.length ? (
        <div className="panel">
          {sections.map(({ id, title, blocks }) => (
            <details key={id} id={id} className="guide" open={id === wanted}>
              <summary>
                <h2>{title}</h2>
                <Icon name="chevron-down" size={15} />
              </summary>
              <div className="guide__body">
                {blocks.map((block, index) => <Written key={index} block={block} />)}
              </div>
            </details>
          ))}
        </div>
      ) : null}
    </div>
  )
}

function Written({ block }: { block: Block }) {
  switch (block.type) {
    case 'h3': return <h3 className="legend">{block.text}</h3>
    case 'ul': return <ul className="guide__list">{block.items.map((item) => <li key={item}>{item}</li>)}</ul>
    case 'steps': return <ol className="guide__steps">{block.items.map((item) => <li key={item}>{item}</li>)}</ol>
    case 'note': return <p className="guide__note prose">{block.text}</p>
    default: return <p className="prose">{block.text}</p>
  }
}
