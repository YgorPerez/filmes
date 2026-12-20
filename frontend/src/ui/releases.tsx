import { openStorage } from './billboard-marks'
import { useSyncExternalStore } from 'react'
import { buttonClass } from './ds/button-class'

const key = 'finder.release'
const releases = [
  'Instalação na tela de início e avisos neste aparelho.',
  'Páginas salvas para consultar sem conexão.',
  'Alterações pendentes ficam guardadas até você enviar ou descartar. O Finder prepara atualizações em segundo plano.',
]
const current = releases.length

export function WebVersion() {
  return (
    <>
      <h2 className="text-title-s">
        Finder Web · Versão {current} ({import.meta.env.FINDER_BUILD})
      </h2>
      <details>
        <summary className="cursor-pointer py-2">Histórico de versões</summary>
        <History />
      </details>
    </>
  )
}

function seen() {
  try {
    return Number(openStorage()?.getItem(key)) || current
  } catch {
    return current
  }
}
function subscribe(refresh: () => void) {
  function changed(event: StorageEvent) {
    if (event.key === key) refresh()
  }
  window.addEventListener('storage', changed)
  window.addEventListener(key, refresh)
  try {
    if (!openStorage()?.getItem(key))
      openStorage()?.setItem(key, String(current))
  } catch {
    // History remains available without storage.
  }
  return () => {
    window.removeEventListener('storage', changed)
    window.removeEventListener(key, refresh)
  }
}

function History({ since = 0 }: { since?: number }) {
  return (
    <ul className="grid gap-sm text-body-m">
      {releases
        .slice(since)
        .map((note, index) => (
          <li key={note}>
            <strong>Versão {since + index + 1}</strong> · {note}
          </li>
        ))
        .reverse()}
    </ul>
  )
}

export function News() {
  const since = useSyncExternalStore(subscribe, seen, () => current)
  if (since >= current) return null
  return (
    <section
      aria-label="Novidades do Finder"
      className="grid gap-sm rounded-md border border-line bg-raised p-4 text-fg"
    >
      <h2 className="text-title-s">Novidades do Finder</h2>
      <History since={since} />
      <button
        type="button"
        className={buttonClass({ variant: 'secondary' })}
        onClick={() => {
          try {
            openStorage()?.setItem(key, String(current))
          } catch {
            return
          }
          window.dispatchEvent(new Event(key))
        }}
      >
        Entendi
      </button>
    </section>
  )
}
