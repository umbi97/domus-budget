import type { Member } from '../state/types'

/* Who is who is said by a printer's screen, never by a colour: the four inks
   already mean something. The pattern follows the order members joined in, so
   every device draws the same person the same way. */
export const SCREENS = ['solid', 'hatch', 'dot', 'cross', 'open'] as const

export interface Mark {
  name: string
  initials: string
  screen: (typeof SCREENS)[number]
}

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean)
  const letters = words.length > 1
    ? [...words[0]].slice(0, 1).concat([...words[words.length - 1]].slice(0, 1))
    : [...(words[0] ?? '?')].slice(0, 2)
  return letters.join('').toLocaleUpperCase()
}

const known = new WeakMap<Member[], Map<string, Mark>>()

export function marksOf(users: Member[]): Map<string, Mark> {
  let marks = known.get(users)
  if (!marks) {
    marks = new Map(users.map((user, index) => [user.id, {
      name: user.name,
      initials: initials(user.name),
      screen: SCREENS[index % SCREENS.length],
    }]))
    known.set(users, marks)
  }
  return marks
}
