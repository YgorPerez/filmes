/** shadcn's colour variables (`--background`, `--primary`…) as Sala de
 * cinema tokens (#2748, DESIGN.md): the one mapping that the app's React
 * Native Reusables (`uniwindTheme`) and the web's shadcn (`shadcnWebTheme`,
 * #2747) both read, so `bg-primary` is the velvet everywhere and
 * `border-input` the `line-strong` outline of a secondary choice. */
export const SHADCN = {
  background: 'canvas',
  foreground: 'fg',
  card: 'raised',
  'card-foreground': 'fg',
  popover: 'raised',
  'popover-foreground': 'fg',
  primary: 'brand',
  'primary-foreground': 'on-brand',
  secondary: 'raised',
  'secondary-foreground': 'fg',
  muted: 'sunken',
  'muted-foreground': 'fg-2',
  accent: 'lifted',
  'accent-foreground': 'fg',
  destructive: 'error',
  border: 'line',
  input: 'line-strong',
  ring: 'fg',
} as const

/** shadcn's `--radius`, the radius of a button and a field: `md`. */
export const SHADCN_RADIUS = 'md'
