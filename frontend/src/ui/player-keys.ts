import { formatForAria, type RegisterableHotkey } from '@tanstack/react-hotkeys'

// The player's keys (#3488), in the order the list under ? has them. They are
// registered from this table (`Shortcuts` and `usePlayerKey`, in
// finder-player.tsx), and the list and the buttons' hints read it: neither can
// name a key that does something else.

export type PlayerKey = {
  keys: readonly [string, ...string[]]
  /** What it does, as the list says it. */
  does: string
  /** Holding it goes on. */
  held?: boolean
}

export const PLAYER_KEYS = {
  pause: {
    keys: ['Space', 'k'],
    does: 'Reproduzir ou pausar',
  },
  back: {
    keys: ['ArrowLeft', 'j'],
    does: 'Retroceder 10 segundos',
    held: true,
  },
  forward: {
    keys: ['ArrowRight', 'l'],
    does: 'Avançar 10 segundos',
    held: true,
  },
  jump: {
    keys: ['0-9'],
    does: 'Ir para 0% a 90% do vídeo',
    held: true,
  },
  louder: {
    keys: ['ArrowUp'],
    does: 'Aumentar o volume',
    held: true,
  },
  quieter: {
    keys: ['ArrowDown'],
    does: 'Diminuir o volume',
    held: true,
  },
  mute: {
    keys: ['m'],
    does: 'Ligar ou desligar o som',
  },
  subtitles: {
    keys: ['c'],
    does: 'Ligar ou desligar a legenda',
  },
  earlier: { keys: ['g'], does: 'Legenda 0,5 s antes' },
  later: { keys: ['h'], does: 'Legenda 0,5 s depois' },
  float: {
    keys: ['i'],
    does: 'Janela flutuante',
  },
  fullscreen: { keys: ['f'], does: 'Tela cheia' },
  list: { keys: ['?'], does: 'Abrir ou fechar esta lista' },
} satisfies Record<string, PlayerKey>

export type PlayerKeyName = keyof typeof PLAYER_KEYS

/** The keys that answer now: `without` are those with nothing to act on. */
export const playerKeys = (
  without: readonly (PlayerKeyName | false)[],
): PlayerKey[] =>
  Object.entries(PLAYER_KEYS).flatMap(([name, key]) =>
    without.includes(name as PlayerKeyName) ? [] : [key],
  )

const NAMES: Record<string, string> = {
  Space: 'espaço',
  ArrowLeft: '←',
  ArrowRight: '→',
  ArrowUp: '↑',
  ArrowDown: '↓',
  '0-9': '0 a 9',
}

export const keyName = (key: string) => NAMES[key] ?? key

/** A key of the table as TanStack Hotkeys spells it. */
export const hotkeysOf = (key: string) =>
  (key === '0-9'
    ? '0123456789'.split('')
    : [key.length === 1 ? key.toUpperCase() : key]) as RegisterableHotkey[]

/** `aria-keyshortcuts` of the button that does the same. */
export const ariaKeys = (name: PlayerKeyName) =>
  PLAYER_KEYS[name].keys
    .flatMap(hotkeysOf)
    .map((key) => formatForAria(key))
    .join(' ')
