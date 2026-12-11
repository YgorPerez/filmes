// The app's one set of drawn icons (DESIGN.md, from the Locadora de bairro
// prototype): authored SVG on a 24px grid, a 1.8 stroke in the text's
// colour, round caps, never a glyph or an emoji. Always beside a word, so
// they are hidden from screen readers. The Cartaz keeps its own copy
// (billboard-icons.tsx), since the MCP Apps view is self-contained.

const PATHS = {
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
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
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

export type KitIconName = keyof typeof PATHS

export function KitIcon({
  name,
  className = 'size-5',
}: {
  name: KitIconName
  className?: string
}) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`shrink-0 ${className}`}
    >
      {PATHS[name]}
    </svg>
  )
}
