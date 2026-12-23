import type { FailureReport } from '@filmes/engine'
import type { Failure } from '@filmes/finder/failure-report'
import { playingNow } from '@filmes/finder/playback-outcome'
import {
  sendByButton,
  siteReport,
  takesWords,
} from '@filmes/finder/web-failure-report'
import { useRouter } from '@tanstack/react-router'
import { REPORT_SPOT } from '#/content/terms'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type RefObject,
} from 'react'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { TextArea } from './ds/field'
import { Notice } from './ds/notice'
import SheetDialog from './ds/sheet-dialog'
import { Facts, FileFacts, Steps } from './report-facts'
import { REPORT, type ReportSheetProps } from './report-sheet'
import { whatFacts, whereFacts } from './report-values'

// The sheet of "Relatar problema" (#2928), which its button (`ReportProblem`, `report-button.tsx`) loads when pressed.
// It shows what goes, as it was at that moment, and sends it only when she says so. The switch of the automatic
// reports does not hold it. On a Perfil infantil, which only the server knows, it takes no text and no image.

const COPY = {
  title: REPORT,
  lead: 'Mande o que está acontecendo agora, para a gente repetir e consertar.',
  text: 'O que aconteceu?',
  textHint: 'Se quiser. Não escreva senha nem chave.',
  pick: 'Juntar uma imagem',
  change: 'Trocar a imagem',
  remove: 'Tirar a imagem',
  image: 'A imagem que vai junto',
  wrongImage: 'Não deu para abrir esta imagem. Escolha outra.',
  what: 'O que vai junto',
  more: 'Arquivo e últimos passos',
  kept: 'Vai com a sua Conta, se você entrou com uma. Só a administração lê, e some em 30 dias.',
  plain: 'Vai sem nome. Só a administração lê, e some em 30 dias.',
  send: 'Enviar',
  sending: 'Enviando…',
  sent: 'Problema enviado. Obrigado!',
  close: 'Fechar',
  busy: 'Você já mandou vários agora há pouco. Tente de novo mais tarde.',
  failed: 'Não deu para enviar. Confira a conexão e tente de novo.',
}

/** What is happening now: the play, or the page. The address stays: it may
 * carry a name or a key. */
function happening(here: string | undefined) {
  const play = playingNow()
  if (play) return play
  // The link of `/entrar`, which has no script to open this there.
  const route = location.hash === REPORT_SPOT ? '/entrar' : here
  const failure: Failure = { operation: 'page', code: 'reported', route }
  // Nothing about a file of her own leaves, its title included.
  if (play === null) return [failure, []] as const
  const film = /\btt\d{7,10}\b/.exec(location.href)?.[0]
  return [{ ...failure, film }, []] as const
}

const MAX_SIDE = 1600
/** The server takes 1 MB; base64 makes it a third longer. */
const MAX_LENGTH = 1_390_000

/** Any picture as a JPEG in base64: drawn again, smaller, so it leaves
 * without where and when it was taken. */
async function jpegOf(file: File) {
  const picture = await createImageBitmap(file)
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(picture.width * scale))
  canvas.height = Math.max(1, Math.round(picture.height * scale))
  const context = canvas.getContext('2d')!
  // What is clear in the picture would turn black.
  context.fillStyle = 'white'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(picture, 0, 0, canvas.width, canvas.height)
  picture.close()
  for (const quality of [0.85, 0.6, 0.3]) {
    const [head, image] = canvas.toDataURL('image/jpeg', quality).split(',')
    if (head?.startsWith('data:image/jpeg') && image!.length <= MAX_LENGTH)
      return image
  }
  throw new Error('no JPEG that fits')
}

/** Keeps her keys and taps from the player, which hears every one inside
 * it: a tap on the sheet would play the film. Esc closes here, on its way in:
 * once a turned phone draws the player's panel again, Chrome gives the
 * dialog's own `cancel` to that newer one. */
function useOwnInput(
  box: RefObject<HTMLDivElement | null>,
  onClose: () => void,
) {
  const close = useEffectEvent(onClose)
  useEffect(() => {
    const element = box.current
    const over = new AbortController()
    const { signal } = over
    const stop = (event: Event) => event.stopPropagation()
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      close()
    }
    element?.addEventListener('keydown', escape, { capture: true, signal })
    element?.addEventListener('keydown', stop, { signal })
    element?.addEventListener('pointerdown', stop, { signal })
    element?.addEventListener('pointerup', stop, { signal })
    return () => over.abort()
  }, [box])
}

/** The title as the page names it, for her to read; the report says its id. */
const titleHere = (film: string | undefined) =>
  film && (document.querySelector('h1')?.textContent || film)

function useReport(
  who: readonly string[],
  hers: { text?: string; image?: string },
) {
  const router = useRouter({ warn: false })
  const [{ watchers, report, title }] = useState(() => {
    const [failure, playing] = happening(router?.state.matches.at(-1)?.routeId)
    return {
      watchers: playing.length > 0 ? playing : who,
      title: titleHere(failure.film),
      report: siteReport(
        import.meta.env.FINDER_VERSION,
        failure,
      ) as FailureReport,
    }
  })
  /** Whether it takes her text and image; unknown until the server says. */
  const [words, setWords] = useState<boolean>()
  const [state, setState] = useState<'open' | 'sending' | 'sent'>('open')
  const [problem, setProblem] = useState<string>()
  useEffect(() => {
    takesWords(watchers).then(setWords, () => setWords(false))
  }, [watchers])
  const send = async () => {
    setState('sending')
    setProblem(undefined)
    const said = words ? hers : {}
    const status = await sendByButton({ watchers, report, ...said })
    setState(status === 204 ? 'sent' : 'open')
    if (status !== 204) setProblem(status === 429 ? COPY.busy : COPY.failed)
  }
  return { report, title, words, state, problem, send }
}

export function ReportSheet({
  watchers,
  child = false,
  onClose,
}: ReportSheetProps) {
  const [text, setText] = useState('')
  const [image, setImage] = useState<string>()
  const { report, title, words, state, problem, send } = useReport(
    watchers,
    child ? {} : { text: text.trim() || undefined, image },
  )
  const box = useRef<HTMLDivElement>(null)
  useOwnInput(box, onClose)
  const sent = state === 'sent'
  const writes = words === true && !child
  return (
    <div ref={box} className="contents">
      <SheetDialog
        open
        onClose={onClose}
        title={COPY.title}
        footer={
          sent ? (
            <Button size="lg" autoFocus onClick={onClose}>
              {COPY.close}
            </Button>
          ) : (
            <SendButton
              busy={state === 'sending'}
              ready={words !== undefined}
              send={send}
            />
          )
        }
      >
        {sent ? (
          <Notice tone="ok">{COPY.sent}</Notice>
        ) : (
          <div className="flex flex-col gap-5">
            <p className="text-body-m text-pretty">{COPY.lead}</p>
            {writes && <Hers {...{ text, setText, image, setImage }} />}
            <WhatGoes report={report} title={title} />
            <p className="text-caption text-pretty text-fg-2">
              {words === false || child ? COPY.plain : COPY.kept}
            </p>
            {problem && <Notice tone="alert">{problem}</Notice>}
          </div>
        )}
      </SheetDialog>
    </div>
  )
}

/** Her words and her picture, both only if she wants. */
function Hers({
  text,
  setText,
  image,
  setImage,
}: {
  text: string
  setText: (text: string) => void
  image: string | undefined
  setImage: (image: string | undefined) => void
}) {
  return (
    <>
      <TextArea
        label={COPY.text}
        hint={COPY.textHint}
        maxLength={1000}
        value={text}
        onChange={(event) => setText(event.target.value)}
      />
      <ImageField image={image} change={setImage} />
    </>
  )
}

function SendButton({
  busy,
  ready,
  send,
}: {
  busy: boolean
  ready: boolean
  send: () => Promise<void>
}) {
  return (
    <Button size="lg" disabled={busy || !ready} onClick={() => void send()}>
      {busy ? COPY.sending : COPY.send}
    </Button>
  )
}

function ImageField({
  image,
  change,
}: {
  image: string | undefined
  change: (image: string | undefined) => void
}) {
  const [wrong, setWrong] = useState(false)
  const pick = async (file: File | undefined) => {
    if (!file) return
    const jpeg = await jpegOf(file).catch(() => undefined)
    setWrong(jpeg === undefined)
    change(jpeg)
  }
  return (
    <div className="flex flex-col items-start gap-3">
      {image && (
        <img
          src={`data:image/jpeg;base64,${image}`}
          alt={COPY.image}
          className="max-h-60 max-w-full rounded-sm border border-line"
        />
      )}
      <div className="flex flex-wrap gap-2">
        <label
          className={buttonClass({
            variant: 'secondary',
            className:
              'focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-brand-ink',
          })}
        >
          {image ? COPY.change : COPY.pick}
          <input
            type="file"
            accept="image/*"
            className="sr-only"
            onChange={(event) => {
              void pick(event.target.files?.[0])
              // The same file picked again is a change too.
              event.target.value = ''
            }}
          />
        </label>
        {image && (
          <Button variant="quiet" onClick={() => change(undefined)}>
            {COPY.remove}
          </Button>
        )}
      </div>
      {wrong && <Notice tone="alert">{COPY.wrongImage}</Notice>}
    </div>
  )
}

/** Everything the report says, by the names Operações gives it. */
function WhatGoes({
  report,
  title,
}: {
  report: FailureReport
  title: string | undefined
}) {
  const { file, steps } = report
  return (
    <section aria-label={COPY.what} className="flex flex-col gap-3">
      <h3 className="text-title-s">{COPY.what}</h3>
      <Facts
        facts={[['Título', title], ...whatFacts(report), ...whereFacts(report)]}
      />
      {(file || steps) && (
        <details>
          <summary className={buttonClass({ variant: 'quiet' })}>
            {COPY.more}
          </summary>
          <div className="flex flex-col gap-4 pt-2">
            {file && <FileFacts file={file} />}
            {steps && <Steps steps={steps} />}
          </div>
        </details>
      )}
    </section>
  )
}
