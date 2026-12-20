// Throwaway #2323 and #2325. Compare three home layouts and episode transitions in one Finder story via ?variant=A/B/C.
import { useState, useEffect, useLayoutEffect, useRef } from 'react'
import type { TitleCard } from '@filmes/finder/title-card'
import { SAMPLE_FILMS } from './theme-decorators'
import './finder-prototype.css'

export default {
  title: 'Design system/Finder prototype',
  parameters: { layout: 'fullscreen' },
}
const series: TitleCard = {
  id: 'coast',
  kind: 'show',
  title: 'O último farol da costa e o segredo das cartas que nunca chegaram',
  year: 2024,
  imdbRating: 8.2,
  predicted: { value: 8.9, confidence: 0.84 },
  progress: 0.38,
  seen: 'seen',
}
const films: TitleCard[] = SAMPLE_FILMS.slice(0, 5).map((f) => ({
  ...f,
  imdbRating: 8.1,
  predicted: { value: f.predicted, confidence: 0.75 },
}))
const layouts = ['A', 'B', 'C']
const origins = [
  'Início',
  'Explorar',
  'Sessões',
  'Amigos',
  'Você',
  'Casa',
  'Link',
]
const names = ['A · Grade', 'B · Lista', 'C · Destaque']
const episodes = ['A carta', 'Maré baixa', 'O sinal', 'Travessia']
type Screen =
  | 'root'
  | 'details'
  | 'menu'
  | 'player'
  | 'sheet'
  | 'bulk'
  | 'gap'
  | 'request'
  | 'downloads'
type Frame = { screen: Screen; focus: string; y: number }
const code = (i: number) => 'T' + (1 + Math.floor(i / 4)) + 'E' + ((i % 4) + 1)
const number = (v: number) => String(v).replace('.', ',')
function Switcher({
  variant,
  change,
}: {
  variant: number
  change: (v: number) => void
}) {
  return (
    <aside>
      <button aria-label="Anterior" onClick={() => change(-1)}>
        ←
      </button>
      {names[variant]}
      <button aria-label="Seguinte" onClick={() => change(1)}>
        →
      </button>
    </aside>
  )
}
function Prototype() {
  const q = new URLSearchParams(location.search)
  const [variant, setVariant] = useState(
    Math.max(0, layouts.indexOf(q.get('variant') ?? 'A')),
  )
  const [tv, setTv] = useState(q.has('tv'))
  const [scale, setScale] = useState(1)
  const [group, setGroup] = useState(true)
  const [origin, setOrigin] = useState('Início')
  const [filter, setFilter] = useState(false)
  const [draft, setDraft] = useState(false)
  const [title, setTitle] = useState(series)
  const [season, setSeason] = useState(1)
  const [playing, setPlaying] = useState(0)
  const [marked, setMarked] = useState(0)
  const [undo, setUndo] = useState<number | null>(null)
  const [auto, setAuto] = useState(true)
  const [seconds, setSeconds] = useState<number | null>(null)
  const [saved, setSaved] = useState<string[]>([])
  const [screen, setScreen] = useState<Screen>('root')
  const stack = useRef<Frame[]>([])
  const restore = useRef<Frame | null>(null)
  const [invoker, setInvoker] = useState('')
  const [interrupted, setInterrupted] = useState(false)
  const [paused, setPaused] = useState(false)
  const [notice, setNotice] = useState('')
  function change(delta: number) {
    const next = (variant + delta + 3) % 3
    const url = new URL(location.href)
    url.searchParams.set('variant', layouts[next]!)
    history.replaceState(history.state, '', url)
    setVariant(next)
  }
  function enter(next: Screen, focus = '') {
    stack.current.push({
      screen,
      focus: focus || document.activeElement?.id || '',
      y: scrollY,
    })
    history.pushState({ finder: true }, '')
    setSeconds(null)
    setScreen(next)
  }
  function back() {
    if (stack.current.length) history.back()
  }
  useEffect(() => {
    const pop = () => {
      const frame = stack.current.pop()
      if (!frame) return
      if (frame.screen === 'player') setSeason(1 + Math.floor(playing / 4))
      restore.current = frame
      setSeconds(null)
      setScreen(frame.screen)
    }
    history.scrollRestoration = 'manual'
    window.addEventListener('popstate', pop)
    return () => window.removeEventListener('popstate', pop)
  }, [playing])
  useLayoutEffect(() => {
    const frame = restore.current
    restore.current = null
    window.scrollTo(0, frame?.y ?? 0)
    const target =
      document.getElementById(frame?.focus || 'first') ??
      document.getElementById('first')
    target?.focus({ preventScroll: true })
    if (
      target &&
      (target.getBoundingClientRect().bottom < 48 ||
        target.getBoundingClientRect().top > innerHeight - 145)
    )
      target.scrollIntoView({ block: 'center' })
  }, [screen, origin])
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (
        (e.target as HTMLElement)?.closest(
          'input,select,textarea,[contenteditable]',
        )
      )
        return
      if (e.key === 'Escape' || e.key === 'BrowserBack') {
        e.preventDefault()
        back()
        return
      }
      if (!e.key.startsWith('Arrow')) return
      const horizontal = ['ArrowRight', 'ArrowLeft'].includes(e.key)
      const dir = ['ArrowRight', 'ArrowDown'].includes(e.key) ? 1 : -1
      e.preventDefault()
      if (horizontal && (!tv || (e.target as HTMLElement).closest('aside'))) {
        change(dir)
        return
      }
      const source = document.activeElement
      if (tv && horizontal && source?.closest('article')) {
        const sibling = source
          .closest('article')!
          .querySelector<HTMLElement>(dir === 1 ? '.more' : '.tile')
        if (sibling && sibling !== source) {
          sibling.focus()
          return
        }
      }
      const center = (el: Element) => {
        const r = el.getBoundingClientRect()
        return [r.x + r.width / 2, r.y + r.height / 2] as const
      }
      const [x, y] = center(document.activeElement!)
      let score = Infinity
      let winner: HTMLElement | undefined
      for (const el of document.querySelectorAll<HTMLElement>(
        '.finderLab button',
      )) {
        const [a, b] = center(el)
        const along = dir * (horizontal ? a - x : b - y)
        const across = Math.abs(horizontal ? b - y : a - x)
        if (
          el.getClientRects().length &&
          along > 6 &&
          along + across * 3 < score
        ) {
          score = along + across * 3
          winner = el
        }
      }
      winner?.focus()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  })
  function play(i: number) {
    const parent = stack.current.findLast(
      (f) => f.screen === 'details' || f.screen === 'sheet',
    )
    if (parent && parent.focus.startsWith('play')) parent.focus = 'play' + i
    setPlaying(i)
    setPaused(false)
    setSeconds(null)
    setSeason(1 + Math.floor(i / 4))
    if (screen === 'sheet' || screen === 'gap') {
      const player = stack.current.findLastIndex((f) => f.screen === 'player')
      if (player >= 0) {
        history.go(player - stack.current.length)
        return
      }
    }
    if (screen !== 'player') enter('player')
    else document.getElementById('first')?.focus()
  }
  useEffect(() => {
    if (!seconds || !auto) return
    const timer = setTimeout(() => {
      if (seconds === 1) play(playing + 1)
      else setSeconds(seconds - 1)
    }, 1000)
    return () => clearTimeout(timer)
  })
  function open(t: TitleCard, menu = false) {
    setTitle(t)
    setSeason(1)
    setInvoker(document.activeElement?.id ?? '')
    enter(menu ? 'menu' : 'details')
  }
  function card(t: TitleCard, prefix: string) {
    const prediction = group ? t.predicted : undefined
    const full = [
      t.title,
      t.year,
      t.kind ? '2 temporadas' : '2 h',
      prediction &&
        'Prevista ' +
          number(prediction.value) +
          ' com confiança de ' +
          Math.round(prediction.confidence * 100) +
          '%',
      'IMDb ' + number(t.imdbRating!),
      group && t.seen && 'Já vi',
      group && t.progress && '38%',
    ]
      .filter(Boolean)
      .join(', ')
    return (
      <article key={t.id}>
        <button
          id={prefix + t.id}
          className="tile"
          aria-label={full}
          onClick={() => open(t)}
        >
          <span className="poster" aria-hidden="true">
            {t.title[0]}
            {group && t.seen && <small>✓ Já vi</small>}
          </span>
          <span className="copy">
            <strong>{t.title}</strong>
            {group && t.progress && (
              <span>
                <progress value={38} max={100} /> 38%
              </span>
            )}
            {scale < 1.25 && (
              <span>
                {t.year} · {t.kind ? '2 temp.' : '2 h'}
              </span>
            )}
            {prediction && (
              <b>
                Prevista {number(prediction.value)}{' '}
                {scale < 1.5 && (
                  <span>
                    Confiança {Math.round(100 * prediction.confidence)}%
                  </span>
                )}
              </b>
            )}
            {(!prediction || scale < 2) && (
              <span>IMDb {number(t.imdbRating!)}</span>
            )}
          </span>
        </button>
        <button
          id={'more' + prefix + t.id}
          className="more"
          aria-label={'Ações de ' + t.title}
          onClick={() => open(t, true)}
        >
          •••
        </button>
      </article>
    )
  }
  const home = origin === 'Início'
  const main = group ? 'Voltar à Sessão' : 'Ver recomendação'
  function destination(name: string) {
    setOrigin(name)
    window.scrollTo(0, 0)
  }
  const actions = (
    <div className="row">
      <button
        id="first"
        className="primary"
        onClick={() => (group ? destination('Sessões') : open(series))}
      >
        {main}
      </button>
      <button id="ask" onClick={() => enter('request')}>
        Pedir filme
      </button>
    </div>
  )
  const headline = group ? 'Iara e Teo · votação aberta' : series.title
  function VariantA() {
    return (
      <header>
        <small>{group ? 'SESSÃO EM ANDAMENTO' : 'PARA VOCÊ'}</small>
        <h1>{headline}</h1>
        {actions}
      </header>
    )
  }
  function VariantB() {
    return (
      <header className="row">
        {actions}
        <strong>{headline}</strong>
      </header>
    )
  }
  function VariantC() {
    return (
      <header className="feature">
        <div>
          <small>FINDER / HOJE</small>
          <h1>{headline}</h1>
          {actions}
        </div>
      </header>
    )
  }
  const controls = (
    <details>
      <summary>
        Protótipo · {origin} · {scale * 100}%
      </summary>
      <div className="row">
        {['Casa', 'Link', 'Explorar', 'Sessões'].map((o) => (
          <button
            key={o}
            onClick={(e) => {
              e.currentTarget.closest('details')!.open = false
              destination(o)
            }}
          >
            {o}
          </button>
        ))}
        <button id="group" onClick={() => setGroup(!group)}>
          {group ? 'Simular perfil novo' : 'Simular grupo'}
        </button>
        <button
          id="scale"
          onClick={() =>
            setScale(scale === 2 ? 1 : scale === 1.5 ? 2 : scale + 0.25)
          }
        >
          Texto {scale * 100}%
        </button>
        <button id="tv" onClick={() => setTv(!tv)}>
          {tv ? 'Sair da TV' : 'TV'}
        </button>
        <button id="auto" onClick={() => setAuto(!auto)}>
          Automático {auto ? 'sim' : 'não'}
        </button>
      </div>
    </details>
  )
  const browse = (
    <>
      <nav>
        {origins.slice(0, 5).map((name, i) => (
          <button
            key={name}
            aria-current={name === origin ? 'page' : undefined}
            onClick={() => destination(name)}
          >
            <span aria-hidden="true">{['⌂', '⌕', '▣', '♧', '◎'][i]}</span>
            {name}
          </button>
        ))}
      </nav>
      <div className="row">
        <b>Finder · Iara</b>
        <button id="downloads" onClick={() => enter('downloads')}>
          Downloads
        </button>
        {controls}
      </div>
      {home ? (
        [VariantA, VariantB, VariantC][variant]!()
      ) : (
        <>
          <h1>{origin}</h1>
          {origin === 'Sessões' ? (
            <>
              <p>Iara e Teo · votação aberta</p>
              <button
                id="first"
                aria-pressed={draft}
                onClick={() => setDraft(!draft)}
              >
                {draft ? 'Quero · voto não enviado' : 'Quero'}
              </button>
            </>
          ) : origin === 'Casa' || origin === 'Link' ? (
            <p id="first" tabIndex={-1}>
              {origin === 'Casa'
                ? 'Casa de Iara · próxima sessão em grupo'
                : 'Série compartilhada por Teo'}
            </p>
          ) : (
            <button
              id="first"
              aria-pressed={filter}
              onClick={() => setFilter(!filter)}
            >
              {filter ? 'Séries ✓' : 'Só séries'}
            </button>
          )}
        </>
      )}
      {home && group && (
        <>
          <h2>Continuar assistindo · Iara</h2>
          <button
            id="resume"
            onClick={() => {
              setTitle(series)
              play(0)
            }}
          >
            ▶ T1E1 · A carta · 38%
          </button>
        </>
      )}
      <h2>
        {home
          ? group
            ? 'Para vocês'
            : 'Catálogo'
          : origin === 'Explorar'
            ? 'Resultados'
            : origin === 'Sessões'
              ? 'Cartaz'
              : 'Séries em destaque'}
      </h2>
      <section className="tiles">
        {[
          series,
          ...(home || (origin === 'Explorar' && !filter) ? films : []),
        ].map((t) => card(t, 'grid'))}
      </section>
    </>
  )
  const seasons = (
    <div className="row">
      {[1, 2].map((s) => (
        <button
          id={'season' + s}
          key={s}
          aria-pressed={season === s}
          onClick={() => setSeason(s)}
        >
          Temporada {s}
        </button>
      ))}
    </div>
  )
  const list = (
    <section>
      {seasons}
      {episodes.map((name, index) => {
        const i = (season - 1) * 4 + index
        return (
          <div className="episode" key={i}>
            <strong>
              {code(i)} · {name} {i < marked ? '✓' : ''}
            </strong>
            <p>
              {
                [
                  'Uma carta sem remetente aparece na praia.',
                  'Iara segue as pegadas na areia.',
                  'O rádio volta a funcionar.',
                  'Uma tempestade muda o rumo do barco.',
                ][index]
              }
            </p>
            {i === 1 ? (
              <span>Indisponível</span>
            ) : (
              <button id={'play' + i} onClick={() => play(i)}>
                ▶ Assistir {code(i)}
              </button>
            )}
          </div>
        )
      })}
    </section>
  )
  const bulk = (
    <button
      id="bulk"
      onClick={() => {
        setInterrupted(false)
        enter('bulk')
      }}
    >
      Marcar até T{season}E4
    </button>
  )
  const detail = (
    <>
      <h1>{title.title}</h1>
      <p>
        {title.year} · IMDb {number(title.imdbRating!)}{' '}
        {group &&
          title.predicted &&
          '· Prevista ' +
            number(title.predicted.value) +
            ' · Confiança ' +
            Math.round(title.predicted.confidence * 100) +
            '%'}
      </p>
      <button id="watch" className="primary" onClick={() => play(0)}>
        ▶ {group && title.kind ? 'Retomar T1E1' : 'Assistir'}
      </button>
      <p>
        Uma família tenta reconstruir sua história numa cidade que muda mais
        rápido que as pessoas.
      </p>
      <div className="row">
        <button
          id="cast"
          onClick={() => document.getElementById('credits')?.focus()}
        >
          Elenco
        </button>
        {title.kind && (
          <button
            id="jump"
            onClick={() =>
              variant === 1
                ? enter('sheet')
                : document.getElementById('season' + season)?.focus()
            }
          >
            Episódios
          </button>
        )}
      </div>
      {title.kind && variant !== 1 && (
        <div className={variant === 2 ? 'split' : ''}>
          <div>
            <h2>Episódios</h2>
            {bulk}
          </div>
          {list}
        </div>
      )}
      <h2 id="credits" tabIndex={-1}>
        Elenco
      </h2>
      Iara · Teo
    </>
  )
  const player = (
    <>
      <div className="feature">
        <div>
          <small>REPRODUÇÃO SIMULADA · {paused ? 'PAUSADA' : 'EM CURSO'}</small>
          <h2>
            {title.kind
              ? code(playing) + ' · ' + episodes[playing % 4]
              : title.title}
          </h2>
          <progress max={100} value={38} />
        </div>
      </div>
      <div className="row">
        <button id="pause" onClick={() => setPaused(!paused)}>
          {paused ? 'Retomar' : 'Pausar'}
        </button>
        {title.kind && (
          <>
            <button id="picker" onClick={() => enter('sheet')}>
              Episódios
            </button>
            {playing < 7 && (
              <button
                id="end"
                onClick={() => {
                  setPaused(true)
                  if (playing === 0) enter('gap')
                  else if (auto) setSeconds(10)
                  else setSeconds(0)
                }}
              >
                Simular fim
              </button>
            )}
          </>
        )}
      </div>
      {seconds !== null && (
        <p role="status">
          A seguir · {code(playing + 1)} {seconds > 0 && 'em ' + seconds + ' s'}{' '}
          <button id="now" onClick={() => play(playing + 1)}>
            Assistir agora
          </button>
          {seconds > 0 && (
            <button id="cancel" onClick={() => setSeconds(0)}>
              Cancelar
            </button>
          )}
        </p>
      )}
    </>
  )
  const sheet = (
    <>
      <h2>
        {stack.current.at(-1)?.screen === 'player'
          ? 'Em reprodução · ' + code(playing)
          : title.title}
      </h2>
      {stack.current.at(-1)?.screen === 'details' && bulk}
      {list}
    </>
  )
  const screens = {
    root: browse,
    details: detail,
    player,
    sheet,
    bulk: (
      <>
        <h2>Marcar {Math.max(0, season * 4 - marked)} episódios para Iara?</h2>
        <p>Até T{season}E4 inclusive.</p>
        {interrupted ? (
          <p role="alert">Sem conexão. Nenhum episódio marcado.</p>
        ) : (
          <button id="interrupt" onClick={() => setInterrupted(true)}>
            Simular interrupção
          </button>
        )}
        <button
          id="confirm"
          disabled={marked >= season * 4}
          onClick={() => {
            setUndo(marked)
            setMarked(season * 4)
            back()
          }}
        >
          {interrupted ? 'Tentar novamente' : 'Confirmar'}
        </button>
      </>
    ),
    gap: (
      <>
        <h2>T1E2 indisponível</h2>
        <p>O episódio continua sem marcação.</p>
        <button id="skip" onClick={() => play(2)}>
          Pular e assistir T1E3
        </button>
      </>
    ),
    menu: (
      <>
        <h2>{title.title}</h2>
        <button
          id="save"
          onClick={() => {
            setSaved(
              saved.includes(title.id)
                ? saved.filter((id) => id !== title.id)
                : [...saved, title.id],
            )
            back()
          }}
        >
          {saved.includes(title.id) ? 'Remover da lista' : 'Adicionar à lista'}
        </button>
        <button
          id="full"
          onClick={() => {
            setScreen('details')
            window.scrollTo(0, 0)
          }}
        >
          Ficha completa
        </button>
      </>
    ),
    request: (
      <>
        <h2>Pedir filme</h2>
        <button onClick={() => setNotice('Pedido simulado · filme leve')}>
          Filme leve
        </button>
        {notice}
      </>
    ),
    downloads: <h2>Nenhum download</h2>,
  }
  return (
    <div
      data-theme="dark"
      className={'finderLab font-ui ' + layouts[variant] + (tv ? ' tv' : '')}
      style={{ fontSize: (tv ? 24 : 16) * scale }}
    >
      <main className={screen} data-origin={origin} data-source={invoker}>
        {screen !== 'root' && (
          <button id="first" onClick={back}>
            ← {screen === 'bulk' || screen === 'gap' ? 'Cancelar' : 'Voltar'}
          </button>
        )}
        {undo !== null && ['details', 'sheet'].includes(screen) && (
          <p role="status">
            {marked - undo} episódios marcados para Iara{' '}
            <button
              id="undo"
              onClick={() => {
                setMarked(undo)
                setUndo(null)
                document.getElementById('bulk')?.focus()
              }}
            >
              Desfazer
            </button>
          </p>
        )}
        {screens[screen]}
      </main>
      <Switcher variant={variant} change={change} />
    </div>
  )
}
export const Journey = {
  render: () => (import.meta.env.DEV ? <Prototype /> : null),
}
