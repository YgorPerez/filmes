// The design system's icons (#986): authored SVG on a 24px grid, a 1.75 stroke in the text's colour, round caps and
// joins, never a glyph or an emoji. An icon beside a word is hidden from screen readers; an icon alone on a button
// gets its name from the button's `aria-label`.

const PATHS = {
  // Hoje: a ticket, with the punched notch on each side.
  today: (
    <>
      <path d="M4 7.5A1.5 1.5 0 0 1 5.5 6h13A1.5 1.5 0 0 1 20 7.5V10a2 2 0 0 0 0 4v2.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 16.5V14a2 2 0 0 0 0-4z" />
      <path d="M14.5 6.5v2M14.5 11v2M14.5 15.5v2" />
    </>
  ),
  // Explorar: a compass.
  explore: (
    <>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M15.5 8.5l-2 5-5 2 2-5z" />
    </>
  ),
  // Amigos: two people.
  friends: (
    <>
      <circle cx="9" cy="9" r="3" />
      <path d="M3.75 19c.5-3 2.6-4.75 5.25-4.75S13.75 16 14.25 19" />
      <path d="M15.25 6.4a2.7 2.7 0 1 1 0 5.2M16.5 14.4c2 .4 3.4 2 3.75 4.6" />
    </>
  ),
  // Você: one person in a circle.
  you: (
    <>
      <circle cx="12" cy="12" r="8.25" />
      <circle cx="12" cy="10" r="2.75" />
      <path d="M7 17.6c1-2 2.8-3.1 5-3.1s4 1.1 5 3.1" />
    </>
  ),
  filter: <path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  check: <path d="M5 12.5l4.25 4.25L19 7" />,
  pause: <path d="M9 6v12M15 6v12" />,
  // An excluded value: a ring with a bar across, the "no entry".
  exclude: (
    <>
      <circle cx="12" cy="12" r="7.5" />
      <path d="M6.75 17.25l10.5-10.5" />
    </>
  ),
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  search: (
    <>
      <circle cx="10.75" cy="10.75" r="6" />
      <path d="M15.25 15.25L20 20" />
    </>
  ),
  chevronRight: <path d="M9.5 5.5L16 12l-6.5 6.5" />,
  chevronDown: <path d="M5.5 9.5L12 16l6.5-6.5" />,
  back: <path d="M14.5 5.5L8 12l6.5 6.5" />,
  // The aisle light's mark: a five-point star for a Nota.
  star: (
    <path d="M12 4.5l2.3 4.7 5.2.75-3.75 3.65.9 5.15L12 16.3l-4.65 2.45.9-5.15L4.5 9.95l5.2-.75z" />
  ),
  bookmark: <path d="M7 4.5h10v15l-5-3.5-5 3.5z" />,
  eye: (
    <>
      <path d="M3 12s3.25-6 9-6 9 6 9 6-3.25 6-9 6-9-6-9-6z" />
      <circle cx="12" cy="12" r="2.5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4.5l8.25 14.5H3.75z" />
      <path d="M12 10v4M12 16.75v.25" />
    </>
  ),
  // More actions: three dots in a row.
  more: (
    <>
      <circle cx="6" cy="12" r="1.25" />
      <circle cx="12" cy="12" r="1.25" />
      <circle cx="18" cy="12" r="1.25" />
    </>
  ),
  undo: <path d="M9 7.5L5 11.5l4 4M5.5 11.5H15a4 4 0 0 1 0 8h-2" />,
  film: (
    <>
      <rect x="4" y="4.5" width="16" height="15" rx="2" />
      <path d="M8 4.5v15M16 4.5v15M4 9h4M16 9h4M4 15h4M16 15h4" />
    </>
  ),
  // Imagem: how the picture fills the screen, two corners in a frame.
  picture: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="2" />
      <path d="M7 11.5V8.5h3M17 12.5v3h-3" />
    </>
  ),
  // A Curtida: filled once she hearted it.
  heart: (
    <path d="M12 19s-7.25-4.4-7.25-9.5A3.75 3.75 0 0 1 12 7.6a3.75 3.75 0 0 1 7.25 1.9C19.25 14.6 12 19 12 19z" />
  ),
  // A comment: a speech balloon.
  comment: (
    <path d="M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4 3.5V16h-.5A1.5 1.5 0 0 1 5 14.5z" />
  ),
  // Ver na TV: a screen on its foot.
  tv: (
    <>
      <rect x="3.5" y="5" width="17" height="12" rx="2" />
      <path d="M9 20h6" />
    </>
  ),
  // Denunciar: a flag on its pole.
  flag: <path d="M6 20V4.5M6 5h10.5l-2 3.75 2 3.75H6" />,
  // Bloquear: the "no entry" ring, larger, for a person.
  block: (
    <>
      <circle cx="12" cy="12" r="8.25" />
      <path d="M6.2 17.8L17.8 6.2" />
    </>
  ),
  // Private, "só você": a padlock.
  lock: (
    <>
      <rect x="5.5" y="10.5" width="13" height="9" rx="1.5" />
      <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
    </>
  ),
  // A Lista: lines with their bullets.
  list: <path d="M9 7h10M9 12h10M9 17h10M5 7h.01M5 12h.01M5 17h.01" />,
  // Excluir: a bin with its lid, for the danger button that deletes.
  trash: (
    <>
      <path d="M4.5 7h15M9.5 7V5.5A1 1 0 0 1 10.5 4.5h3a1 1 0 0 1 1 1V7" />
      <path d="M6.5 7l.85 11.6a1.5 1.5 0 0 0 1.5 1.4h6.3a1.5 1.5 0 0 0 1.5-1.4L17.5 7" />
      <path d="M10.25 11v5.5M13.75 11v5.5" />
    </>
  ),
  // Compartilhar, as the iPhone draws it: a tray with an arrow out of it,
  // for the steps of "Instalar o app" (#1302).
  share: (
    <>
      <path d="M12 3.75v11M8.25 7.5L12 3.75l3.75 3.75" />
      <path d="M8.5 10.5H7a1.5 1.5 0 0 0-1.5 1.5v6.75A1.5 1.5 0 0 0 7 20.25h10a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5h-1.5" />
    </>
  ),
  // Adicionar à Tela de Início: a plus in a rounded square.
  addToHome: (
    <>
      <rect x="4.5" y="4.5" width="15" height="15" rx="3" />
      <path d="M12 8.5v7M8.5 12h7" />
    </>
  ),
  // An Android browser's menu: three dots, one over the other.
  menuVertical: (
    <>
      <circle cx="12" cy="6" r="1.25" />
      <circle cx="12" cy="12" r="1.25" />
      <circle cx="12" cy="18" r="1.25" />
    </>
  ),
  // Instalar o app: an arrow down onto a phone's home screen.
  install: (
    <>
      <rect x="6.5" y="3.5" width="11" height="17" rx="2" />
      <path d="M12 7.5v6.5M9.25 11.25L12 14l2.75-2.75M10.5 17.5h3" />
    </>
  ),
} as const

// The smaller marks beside text use a slightly heavier stroke and their own optical sizes. Keep those paths when a
// full-size icon shares a name.
const INLINE = {
  home: <path d="M4 11l8-7 8 7v9h-5v-6H9v6H4z" />,
  film: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M3.5 9h17M3.5 15h17M8 5v4M16 5v4M8 15v4M16 15v4" />
    </>
  ),
  people: (
    <>
      <circle cx="9" cy="8.5" r="3" />
      <path d="M3.5 19c.6-3 2.8-4.6 5.5-4.6s4.9 1.6 5.5 4.6" />
      <circle cx="17" cy="9.5" r="2.4" />
      <path d="M15.6 14.6c2.4-.3 4.4 1.1 4.9 3.9" />
    </>
  ),
  // One person and a plus: Chamar, who brings someone in (#1597), apart
  // from Editar Presentes' two people.
  invite: (
    <>
      <circle cx="10" cy="8.5" r="3.2" />
      <path d="M4 19.5c.6-3.2 3-4.9 6-4.9s5.4 1.7 6 4.9" />
      <path d="M19 6.5v5M16.5 9h5" />
    </>
  ),
  // Two sliders: the Painel's line in the Session's ⋯ (#1597), apart from
  // Editar o pedido's tools.
  sliders: (
    <>
      <path d="M4 8h16M4 16h16" />
      <circle cx="9" cy="8" r="2.2" />
      <circle cx="15" cy="16" r="2.2" />
    </>
  ),
  // Four covers, two by two: the Galeria (#556).
  gallery: (
    <>
      <rect x="4" y="3.5" width="6.5" height="7.5" rx="1" />
      <rect x="13.5" y="3.5" width="6.5" height="7.5" rx="1" />
      <rect x="4" y="13" width="6.5" height="7.5" rx="1" />
      <rect x="13.5" y="13" width="6.5" height="7.5" rx="1" />
    </>
  ),
  // The Feed: cards stacked, newest on top.
  feed: (
    <>
      <rect x="4" y="4" width="16" height="7" rx="1.5" />
      <path d="M4 15h16M4 19.5h11" />
    </>
  ),
  // The Diário: an open notebook (#921, the account menu).
  diary: (
    <>
      <path d="M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5z" />
      <path d="M12 6.5v13" />
    </>
  ),
  // The Listas: lines with a mark each.
  list: (
    <path d="M9 6.5h11M9 12h11M9 17.5h11M4.5 6.5h.5M4.5 12h.5M4.5 17.5h.5" />
  ),
  // The Casas: a roof over two people.
  household: (
    <>
      <path d="M3.5 10.5L12 4l8.5 6.5" />
      <circle cx="9.5" cy="12.5" r="2" />
      <circle cx="15" cy="13" r="1.7" />
      <path d="M5.5 20c.4-2.4 2-3.7 4-3.7s3.6 1.3 4 3.7M13.5 16.6c1.9-.3 3.6.8 4 3.4" />
    </>
  ),
  taste: (
    <path d="M12 19.5s-7.5-4.4-7.5-9.6A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.3c0 5.2-7.5 9.6-7.5 9.6z" />
  ),
  logout: (
    <>
      <path d="M14 4.5H6.5A1.5 1.5 0 0 0 5 6v12a1.5 1.5 0 0 0 1.5 1.5H14" />
      <path d="M10.5 12H20M16.5 8.5L20 12l-3.5 3.5" />
    </>
  ),
  tools: (
    <>
      <path d="M4 7h9M17 7h3M4 12h3M11 12h9M4 17h11M19 17h1" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  copy: (
    <>
      <rect x="9" y="9" width="11" height="11" rx="1.5" />
      <path d="M15 9V5.5A1.5 1.5 0 0 0 13.5 4h-8A1.5 1.5 0 0 0 4 5.5v8A1.5 1.5 0 0 0 5.5 15H9" />
    </>
  ),
  chart: <path d="M4.5 4.5v15h15M8.5 16v-4M12.5 16V8M16.5 16v-6" />,
  share: (
    <>
      <path d="M12 14.5V4M8 7.5L12 3.5l4 4" />
      <path d="M8 10.5H6.5A1.5 1.5 0 0 0 5 12v6.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V12a1.5 1.5 0 0 0-1.5-1.5H16" />
    </>
  ),
  arrow: <path d="M5 12h14M13.5 6.5L19 12l-5.5 5.5" />,
  plus: <path d="M12 5v14M5 12h14" />,
  // A fold's mark: points down folded, turns up open (#1299).
  chevron: <path d="M6 9l6 6 6-6" />,
  upload: (
    <path d="M12 15.5V4.5M7 9l5-4.5L17 9M5 15v3.5A1.5 1.5 0 0 0 6.5 20h11a1.5 1.5 0 0 0 1.5-1.5V15" />
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  heart: (
    <path d="M12 19.5s-7.5-4.4-7.5-9.6A4.1 4.1 0 0 1 12 7.6a4.1 4.1 0 0 1 7.5 2.3c0 5.2-7.5 9.6-7.5 9.6z" />
  ),
  star: (
    <path d="M12 3.6l2.6 5.4 5.9.7-4.4 4 1.2 5.9L12 16.7l-5.3 2.9 1.2-5.9-4.4-4 5.9-.7z" />
  ),
  /** Vi e gostei (#1100): an eye with a check for its pupil, never a
   * star or a heart, which read as a like. */
  eyeCheck: (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12z" />
      <path d="M9 12.2l2 2 4-4.2" />
    </>
  ),
  thumbsDown: (
    <>
      <path d="M16.5 13.5V4" />
      <path d="M9.5 17.6l.8-3.6H5.4a1.8 1.8 0 0 1-1.7-2.3l1.9-6.4A1.8 1.8 0 0 1 7.3 4h11.4a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5h-2.3a1.8 1.8 0 0 0-1.6 1l-2.8 5.5a2.6 2.6 0 0 1-2.5-2.4z" />
    </>
  ),
  close: PATHS.close,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.5v.1" />
    </>
  ),
  undo: (
    <>
      <path d="M9 14.5L4 9.5l5-5" />
      <path d="M4 9.5h10a5.5 5.5 0 0 1 0 11h-3" />
    </>
  ),
  grip: <path d="M5 9h14M5 15h14" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="M15 15l5 5" />
    </>
  ),
  alert: (
    <>
      <path d="M12 4l9 16H3z" />
      <path d="M12 10v4.5M12 17.5v.1" />
    </>
  ),
} as const

export type InlineIconName = keyof typeof INLINE

export function InlineIcon({
  name,
  className = 'size-5',
}: {
  name: InlineIconName
  className?: string
}) {
  return (
    <Glyph
      path={INLINE[name]}
      strokeWidth={1.8}
      className={`shrink-0 ${className}`}
    />
  )
}

/** The play action's icon (#2719, spec #2709 D10): the triangle filled,
 * 22px, before the words of Assistir and Continuar on the title page, the
 * home's hero and Continuar, as the phone and the TV draw it. */
export function PlayIcon({
  className = 'size-[22px]',
}: {
  className?: string
}) {
  return (
    <Glyph
      path={INLINE.play}
      filled
      strokeWidth={1.8}
      className={`shrink-0 ${className}`}
    />
  )
}

export type IconName = keyof typeof PATHS

/** One drawn icon, 24px by default, in the current text colour. */
export function Icon({
  name,
  size = 24,
  filled = false,
  className,
}: {
  name: IconName
  size?: number
  /** Fill the shape too (the star of a given Nota, a saved bookmark). */
  filled?: boolean
  className?: string
}) {
  return (
    <Glyph
      path={PATHS[name]}
      size={size}
      filled={filled}
      strokeWidth={1.75}
      className={className}
    />
  )
}

function Glyph({
  path,
  size,
  filled,
  strokeWidth,
  className,
}: {
  path: React.ReactNode
  size?: number
  filled?: boolean
  strokeWidth: number
  className?: string
}) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {path}
    </svg>
  )
}

/** The star of a Nota, for a card that draws its own SVG. */
export function StarShape() {
  return <>{PATHS.star}</>
}

/** One side of the star, cut at its middle: two of them are one star of the
 * scale of a Nota (`star-scale.tsx`), each filled on its own. */
export function HalfStar({
  side,
  className,
}: {
  side: 'left' | 'right'
  className?: string
}) {
  const left = side === 'left'
  return (
    <svg
      aria-hidden="true"
      viewBox={left ? '3 3 9 17' : '12 3 9 17'}
      preserveAspectRatio={left ? 'xMaxYMid' : 'xMinYMid'}
      strokeWidth={1.5}
      strokeLinejoin="round"
      className={className}
    >
      {PATHS.star}
    </svg>
  )
}

const ICON_NAMES = Object.keys(PATHS) as IconName[]

/** Every icon with its name, for the design system's specimen. */
export function IconGrid() {
  return (
    <ul className="flex flex-wrap gap-3 text-fg">
      {ICON_NAMES.map((name) => (
        <li key={name} className="flex w-16 flex-col items-center gap-1">
          <Icon name={name} />
          <span className="text-caption text-fg-2">{name}</span>
        </li>
      ))}
    </ul>
  )
}
