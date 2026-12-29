import { useId } from 'react'
import { t } from '../core/i18n.js'
import { Icon } from '../components/Icon'
import { Input } from '../components/ui'
import { CHOICES, drawnIcon } from '../lib/icons'

/** The app's own drawings, or any emoji for whoever wants something else. The
    emoji is what is stored either way, so it is also what names each drawing:
    a screen reader says it in the reader's own language. */
export function IconPicker({ label, value, onChange }: {
  label: string
  value: string
  onChange: (icon: string) => void
}) {
  const id = useId()
  const drawn = value ? drawnIcon(value) : undefined
  return (
    <div className="field" role="group" aria-labelledby={id}>
      <span className="legend" id={id}>{label}</span>
      <div className="icon-grid">
        {CHOICES.map(([name, emoji]) => (
          <button
            key={name}
            type="button"
            className="icon-btn"
            aria-label={emoji}
            aria-pressed={drawn === name}
            onClick={() => onChange(drawn === name ? '' : emoji)}
          >
            <Icon name={name} size={19} />
          </button>
        ))}
        <Input
          className="icon-grid__own"
          aria-label={t('settings.categories.iconHint')}
          placeholder={t('settings.categories.iconHint')}
          maxLength={8}
          value={drawn ? '' : value}
          onChange={(event) => onChange(event.target.value.trim())}
        />
      </div>
    </div>
  )
}
