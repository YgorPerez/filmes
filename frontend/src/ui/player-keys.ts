import type { ComponentProps, KeyboardEvent } from 'react'
import type { Hotkey } from '@videojs/react'

// The player's keys (#3488), in the order the list under ? has them. They are
// registered from this table (`Shortcuts` and `usePlayerKey`, in
// finder-player.tsx), and the list and the buttons' hints read it: neither can
// name a key that does something else.

type PlayerKey = {
  keys: readonly [string, ...string[]]
  /** What it does, as the list says it. */
  does: string
  /** Video.js does it; a key without one has its handler in the player. */
  action?: ComponentProps<typeof Hotkey>['action']
  value?: number
}

export const PLAYER_KEYS = {
  pause: {
    keys: ['Space', 'k'],
    does: 'Reproduzir ou pausar',
    action: 'togglePaused',
  },
  back: {
    keys: ['ArrowLeft', 'j'],
    does: 'Retroceder 10 segundos',
    action: 'seekStep',
    value: -10,
  },
  forward: {
    keys: ['ArrowRight', 'l'],
    does: 'Avançar 10 segundos',
    action: 'seekStep',
    value: 10,
  },
  jump: {
    keys: ['0-9'],
    does: 'Ir para 0% a 90% do vídeo',
    action: 'seekToPercent',
  },
  louder: {
    keys: ['ArrowUp'],
    does: 'Aumentar o volume',
    action: 'volumeStep',
  },
  quieter: {
    keys: ['ArrowDown'],
    does: 'Diminuir o volume',
    action: 'volumeStep',
  },
  mute: {
    keys: ['m'],
    does: 'Ligar ou desligar o som',
    action: 'toggleMuted',
  },
  subtitles: {
    keys: ['c'],
    does: 'Ligar ou desligar a legenda',
    action: 'toggleSubtitles',
  },
  earlier: { keys: ['g'], does: 'Legenda 0,5 s antes' },
  later: { keys: ['h'], does: 'Legenda 0,5 s depois' },
  float: {
    keys: ['i'],
    does: 'Janela flutuante',
    action: 'togglePictureInPicture',
  },
  fullscreen: { keys: ['f'], does: 'Tela cheia' },
  list: { keys: ['?'], does: 'Abrir ou fechar esta lista' },
} satisfies Record<string, PlayerKey>

export type PlayerKeyName = keyof typeof PLAYER_KEYS

/** The keys, without those that `answers` says have nothing to act on now. */
export const playerKeys = (
  answers: Partial<Record<PlayerKeyName, boolean>>,
): PlayerKey[] =>
  Object.entries(PLAYER_KEYS).flatMap(([name, key]) =>
    answers[name as PlayerKeyName] === false ? [] : [key],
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

/** Alt and a digit is the browser's (on Linux, its tabs), and Video.js takes a
 * digit whatever Alt says: it never hears this one. */
export function leaveToBrowser(event: KeyboardEvent) {
  if (event.altKey && /^\d$/.test(event.key)) event.stopPropagation()
}
