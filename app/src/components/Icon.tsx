/* One drawn icon set. 24px grid, 1.5 stroke, square caps and mitred joins so
   the icons share the ruled character of the rest of the world. */

const PATHS = {
  /* category icons */
  basket: 'M3 8h18l-2 12H5L3 8Zm4 0 3-5m7 5-3-5M9 12v4m6-4v4',
  house: 'M3 11 12 4l9 7M5.5 9.5V20h13V9.5M10 20v-6h4v6',
  bolt: 'M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z',
  car: 'M3 16v-4l2-5h14l2 5v4M3 16h18M3 16v3h3v-3m12 0v3h3v-3M6.5 12h11',
  cross: 'M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5V3Z',
  fork: 'M7 3v7a2 2 0 0 0 4 0V3M9 12v9M15 3c-1.5 2-1.5 6 0 8v10',
  book: 'M4 4h7v16H4V4Zm9 0h7v16h-7V4ZM4 8h7M13 8h7',
  ticket: 'M3 7h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4V7Zm6 0v10',
  shield: 'M12 3 4 6v6c0 4.5 3.5 7.5 8 9 4.5-1.5 8-4.5 8-9V6l-8-3Z',
  paw: 'M7 12.5a2 2 0 1 1 0-4 2 2 0 0 1 0 4Zm10 0a2 2 0 1 1 0-4 2 2 0 0 1 0 4ZM12 21c-3 0-5-1.5-5-3.5S9 13 12 13s5 2.5 5 4.5S15 21 12 21Zm-1.5-11a1.75 1.75 0 1 1 0-3.5 1.75 1.75 0 0 1 0 3.5Zm3 0a1.75 1.75 0 1 1 0-3.5 1.75 1.75 0 0 1 0 3.5Z',
  note: 'M2 6h20v12H2V6Zm4 0v12m12-12v12M12 9.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5Z',
  pen: 'M4 20h4L20 8l-4-4L4 16v4Zm11-13 4 4',
  contract: 'M6 3h9l4 4v14H6V3Zm9 0v4h4M9 11h6M9 17c.8-2 1.8-2.4 2.2-1s1.4 1.4 4.300 0',
  chart: 'M4 20V4M4 20h16M8 16V9m4 7V6m4 10v-5',
  gift: 'M3 10h18v4H3v-4Zm1.5 4V21h15v-7M12 10v11M8.5 10C7 10 6 9 6 7.5S7 5 8.5 5 12 7 12 10c0-3 2-5 3.5-5S18 6 18 7.5 17 10 15.5 10',

  plane: 'M10 21v-2.5l-1-4.5-7 2.5v-2.5L9 9V4.5a1.5 1.5 0 0 1 3 0V9l7 5v2.5L12 14l-.5 4.5L13 20v1l-3 0Z',
  heart: 'M12 20.5 4.2 12.6a4.7 4.7 0 0 1 6.6-6.7L12 7.1l1.2-1.2a4.7 4.7 0 0 1 6.6 6.7L12 20.5Z',
  receipt: 'M5 3h14v18l-2.3-1.5L14.3 21 12 19.5 9.7 21l-2.4-1.5L5 21V3Zm3.5 5h7m-7 4h7m-7 4h4',
  briefcase: 'M3 8h18v12H3V8Zm6 0V4h6v4M3 13h18M12 12v2.5',
  phone: 'M7 2.5h10v19H7v-19ZM10.5 18.5h3',
  cup: 'M4 7h13v8a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4V7Zm13 2h2a2.5 2.5 0 0 1 0 5h-2M8 3v1.5M12.5 3v1.5',
  wrench: 'M14.5 9.5 4 20l-1.5-1.5L13 8a5 5 0 0 1 6.5-5L16.5 6l1.5 1.5 3-3a5 5 0 0 1-6.5 5Z',
  shirt: 'M8 3 2.5 6.5 5 11l2-1v11h10V10l2 1 2.5-4.5L16 3a4 4 0 0 1-8 0Z',
  music: 'M9 18V5l11-2v13M9 18a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0Zm11-2a2.75 2.75 0 1 1-5.5 0 2.75 2.75 0 0 1 5.5 0Z',
  bank: 'M3 9.5 12 4l9 5.5H3ZM3 20.5h18M5.5 10v7.5m4.3-7.5v7.5m4.4-7.5v7.5m4.3-7.5v7.5',
  leaf: 'M5 19c0-9 5-14 15-14 0 10-5 14-12 14H5Zm0 0 8-8',

  /* ui */
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  close: 'M5 5l14 14M19 5 5 19',
  check: 'M4 12.5 9.5 18 20 6.5',
  search: 'M10.5 17a6.5 6.5 0 1 1 0-13 6.5 6.5 0 0 1 0 13Zm5-1.5L21 21',
  filter: 'M3 5h18l-7 8v6l-4 2v-8L3 5Z',
  sort: 'M7 4v16m0 0-3-3m3 3 3-3M17 20V4m0 0-3 3m3-3 3 3',
  calendar: 'M4 6h16v15H4V6Zm0 5h16M8 3v5m8-5v5',
  'chevron-down': 'm6 9.5 6 6 6-6',
  'chevron-right': 'm9.5 6 6 6-6 6',
  'chevron-left': 'm14.5 6-6 6 6 6',
  'arrow-up': 'M12 20V4m0 0-6 6m6-6 6 6',
  'arrow-down': 'M12 4v16m0 0 6-6m-6 6-6-6',
  refund: 'M9 5 4 10l5 5M4 10h11a5 5 0 0 1 0 10h-3',
  'arrow-right': 'M4 12h16m0 0-6-6m6 6-6 6',
  sync: 'M20 6v5h-5M4 18v-5h5M19.2 11a7.5 7.5 0 0 0-13-3.2M4.8 13a7.5 7.5 0 0 0 13 3.2',
  offline: 'M3 3l18 18M2 9a15 15 0 0 1 4.6-2.9M22 9a15 15 0 0 0-11.5-3.9M5.2 12.6a10 10 0 0 1 4.4-2.5M18.8 12.6a10 10 0 0 0-3.4-2.2M8.5 16a5 5 0 0 1 7 0M12 19.5h.01',
  server: 'M3 4h18v6H3V4Zm0 10h18v6H3v-6ZM7 7h.01M7 17h.01',
  alert: 'M12 3 2 20h20L12 3Zm0 6v6m0 3h.01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6m4-6v6',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Zm10-12 4 4',
  people:
    'M9 11a3.5 3.5 0 1 1 0-7 3.5 3.5 0 0 1 0 7Zm-6 9v-1.5C3 15.5 5.5 14 9 14s6 1.5 6 4.5V20M16 4.3a3.5 3.5 0 0 1 0 6.7M18 14.2c2 .6 3 2 3 4.3V20',
  tag: 'M3 3h8l10 10-8 8L3 11V3Zm4 4h.01',
  repeat: 'M4 8h13l-3-3m6 11H7l3 3',
  sliders: 'M4 7h10m4 0h2M4 17h4m4 0h8M15 4v6M9 14v6',
  download: 'M12 4v11m0 0-4-4m4 4 4-4M4 19h16',
  help: 'M12 21a9 9 0 1 1 0-18 9 9 0 0 1 0 18Zm-2-11a2 2 0 1 1 3 1.7c-.7.4-1 .9-1 1.6v.4m0 3h.01',
  ledger: 'M5 3h14v18H5V3Zm0 5h14M5 13h14M9 3v18',
  stats: 'M4 20V4m0 16h16M8 17V8m4 9v-6m4 6V6',
  wallet: 'M3 7h15a2 2 0 0 1 2 2v9H3V7Zm0 0 12-3v3M16 12h2',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  sun: 'M12 16.5a4.5 4.5 0 1 1 0-9 4.5 4.5 0 0 1 0 9ZM12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.4 1.4M17.6 17.6 19 19M19 5l-1.4 1.4M6.4 17.6 5 19',
  moon: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5Z',
  key: 'M15 3a6 6 0 1 1-4.5 10L9 14.5H6.5V17H4v3H2v-3.5L10.5 8A6 6 0 0 1 15 3Zm1.5 4h.01',
  backspace: 'M8 5h13v14H8L2 12l6-7Zm4 4 6 6m0-6-6 6',
  lock: 'M5 11h14v10H5V11Zm3 0V7.5a4 4 0 0 1 8 0V11M12 15v2',
  external: 'M10 5H4v15h15v-6M14 4h6v6m0-6-9 9',
  grip: 'M8 7h8M8 12h8M8 17h8',
  swap: 'M4 8h13l-3-3m6 11H7l3 3',
} as const satisfies Record<string, string>

export type IconName = keyof typeof PATHS

/** Icons whose shape needs a fill rather than a stroke. */
const FILLED = new Set<IconName>(['paw'])

interface Props {
  name: IconName
  size?: number
  className?: string
  strokeWidth?: number
  title?: string
}

export function Icon({ name, size = 20, className, strokeWidth = 1.5, title }: Props) {
  const filled = FILLED.has(name)
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={filled ? 'none' : 'currentColor'}
      strokeWidth={strokeWidth}
      strokeLinecap="square"
      strokeLinejoin="miter"
      className={className}
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
      focusable="false"
    >
      {title ? <title>{title}</title> : null}
      <path d={PATHS[name]} fill={filled ? 'currentColor' : 'none'} />
    </svg>
  )
}
