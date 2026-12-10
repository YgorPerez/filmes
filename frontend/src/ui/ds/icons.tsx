// The design system's icons (#986): authored SVG on a 24px grid, a 1.75
// stroke in the text's colour, round caps and joins, never a glyph or an
// emoji. An icon beside a word is hidden from screen readers; an icon alone
// on a button gets its name from the button's `aria-label`.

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
  // A Curtida: filled once she hearted it.
  heart: (
    <path d="M12 19s-7.25-4.4-7.25-9.5A3.75 3.75 0 0 1 12 7.6a3.75 3.75 0 0 1 7.25 1.9C19.25 14.6 12 19 12 19z" />
  ),
  // A comment: a speech balloon.
  comment: (
    <path d="M5 6.5A1.5 1.5 0 0 1 6.5 5h11A1.5 1.5 0 0 1 19 6.5v8a1.5 1.5 0 0 1-1.5 1.5H11l-4 3.5V16h-.5A1.5 1.5 0 0 1 5 14.5z" />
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
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      {PATHS[name]}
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
