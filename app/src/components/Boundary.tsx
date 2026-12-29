import { Component, type ReactNode } from 'react'
import { t } from '../core/i18n.js'
import { Button } from './ui'

/** One screen that fails must not take the others with it: without this, React
    removes the whole page. Nothing is lost either way, and it says so. */
export class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children
    return (
      <div className="page">
        <h1 className="page-title">{t('app.broken.title')}</h1>
        <p className="prose">{t('app.broken.body')}</p>
        <div><Button variant="primary" onClick={() => location.reload()}>{t('app.broken.reload')}</Button></div>
      </div>
    )
  }
}
