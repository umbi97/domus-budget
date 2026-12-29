/* An icon is stored as the emoji somebody chose, and travels to devices that
   may show nothing else, so that is what stays in the data. Here the common
   ones are drawn in the app's own hand. One that is not listed is shown as it
   was chosen. */

import type { IconName } from '../components/Icon'

/** What the icon picker offers, and the emoji each drawing is stored as. */
export const CHOICES: [IconName, string][] = [
  ['house', '🏠'], ['basket', '🛒'], ['fork', '🍽️'], ['cup', '☕'],
  ['car', '🚗'], ['plane', '✈️'], ['ticket', '🎭'], ['music', '🎵'],
  ['gift', '🎁'], ['heart', '💚'], ['cross', '💊'], ['paw', '🐾'],
  ['bolt', '⚡'], ['phone', '📱'], ['wrench', '🔧'], ['shirt', '👕'],
  ['book', '📚'], ['briefcase', '💼'], ['receipt', '🧾'], ['shield', '🛡️'],
  ['note', '💶'], ['bank', '🏦'], ['chart', '📈'], ['leaf', '🌱'],
]

const ALIKE: Partial<Record<IconName, string>> = {
  house: '🏡🏘🏢',
  basket: '🛍',
  fork: '🍴🍕🍔🍝🥗',
  cup: '🍺🍷🍻🥤',
  car: '🚙🚘🚕🚌🚲⛽',
  plane: '🛫🧳🏖',
  ticket: '🎬🎟🎫🎨🎮',
  music: '🎶🎸🎧',
  heart: '❤💙💜🧡💛',
  cross: '🏥🩺⚕💉🩹',
  paw: '🐶🐱🐕🐈',
  bolt: '💡🔌🔋',
  phone: '☎📞',
  wrench: '🛠🔨🧰',
  shirt: '👗👟👖👚',
  book: '📖🎓🏫📝',
  shield: '☂',
  bank: '🏛',
  note: '💰💵🪙💳💷',
  chart: '📊📉',
  leaf: '🌿🌳🪴',
}

const plain = (emoji: string) => emoji.replace(/\uFE0F/g, '').trim()

const DRAWN = new Map<string, IconName>()
for (const [name, emoji] of CHOICES) {
  DRAWN.set(plain(emoji), name)
  for (const other of ALIKE[name] ?? '') DRAWN.set(plain(other), name)
}

export const drawnIcon = (icon: string): IconName | undefined => DRAWN.get(plain(icon))
