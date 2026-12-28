// What stands over the film or its page while a TV takes a title (#3768): the
// TVs there are, a question, a wait, or why it does not play there.
import { lazy, Suspense, useState } from 'react'
import { CHROMECAST_LABEL, optionRowLabel } from '@filmes/finder/player-options'
import { TV_GUIDE_PATH } from '#/content/paths'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import type { Picked, Shown } from './handing'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'

const ModalDialog = lazy(() => import('./ds/modal-dialog'))

const ROLES = {
  wait: 'status',
  ask: undefined,
  refused: 'alert',
  list: undefined,
  code: undefined,
  left: 'status',
} as const

/** What the last button says, when it is not Cancelar. */
const OUT: Partial<Record<Shown['step'], string>> = {
  refused: 'Fechar',
  left: 'Continuar aqui',
}

const titleOf = (shown: Shown) =>
  shown.step === 'list'
    ? optionRowLabel('tv')
    : shown.step === 'ask' || shown.step === 'code'
      ? shown.title
      : shown.words

/** None where it stands over a page that already has its Chromecast. */
type ListProps = {
  pick?: (picked: Picked) => void
  /** The Finder app of this phone opens the TV. */
  app?: () => void
  /** The guide of the TVs opened in another tab. */
  guide?: () => void
  /** Finder's own receiver on a Chromecast. */
  cast?: () => void
}

/** The TVs. A row never changes places under her pointer: `choose-tv.ts` puts
 * what is found after what was there. */
function List({
  shown: { choices, note },
  pick,
  app,
  guide,
  cast,
}: ListProps & { shown: Extract<Shown, { step: 'list' }> }) {
  return (
    <>
      {choices.map((choice) => {
        if (choice.route === 'guide')
          return (
            <AppLink
              key="guide"
              href={TV_GUIDE_PATH}
              onClick={guide}
              target="_blank"
              rel="noreferrer"
              className={buttonClass({ variant: 'secondary' })}
            >
              {choice.label}
            </AppLink>
          )
        if (choice.route === 'cast' || choice.route === 'app')
          return (
            <Button
              key={choice.route}
              variant="secondary"
              onClick={choice.route === 'cast' ? cast : app}
            >
              {choice.label}
            </Button>
          )
        const { route: _, label, ...picked } = choice
        return (
          <Button
            key={Object.values(picked).join()}
            variant="secondary"
            onClick={() => pick?.(picked)}
          >
            {label}
          </Button>
        )
      })}
      {note && (
        <p className="text-body-m text-fg-2" role="status">
          {note}
        </p>
      )}
    </>
  )
}

/** Google's code: it goes to the TV and is not kept. */
function CodeForm({
  shown: { text, wrong },
  code,
}: {
  shown: Extract<Shown, { step: 'code' }>
  code?: (typed: string) => void
}) {
  const [typed, setTyped] = useState('')
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        code?.(typed)
      }}
    >
      <p className="text-body-m text-fg-2">{text}</p>
      <Label htmlFor="google-tv-code">Código que está na TV</Label>
      <Input
        id="google-tv-code"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
        // The six characters, and the spaces she may put between them.
        maxLength={9}
        code="text"
        autoCapitalize="characters"
        autoComplete="off"
        spellCheck={false}
      />
      {wrong && (
        <p role="alert" className="text-body-m">
          O código não confere. Olhe na TV e digite de novo.
        </p>
      )}
      <Button type="submit">Confirmar</Button>
    </form>
  )
}

/** Over the picture, the film stopped under it, or over a title's page. */
export function HandDialog({
  shown,
  answer,
  code,
  cancel,
  ...list
}: ListProps & {
  shown: Shown
  code?: (typed: string) => void
  answer: (id: number) => void
  cancel: () => void
}) {
  const title = titleOf(shown)
  return (
    <Suspense>
      <ModalDialog open onClose={cancel} look="question" label={title}>
        <div className="grid gap-3">
          <p
            className="font-ui text-title-m text-balance"
            role={ROLES[shown.step]}
          >
            {title}
          </p>
          {shown.step === 'ask' && shown.text && (
            <p className="text-body-m text-fg-2">{shown.text}</p>
          )}
          {shown.step === 'ask' &&
            shown.answers.map(({ id, text }) => (
              <Button key={id} onClick={() => answer(id)}>
                {text}
              </Button>
            ))}
          {shown.step === 'list' && <List shown={shown} {...list} />}
          {shown.step === 'left' && shown.cast && (
            <Button variant="secondary" onClick={list.cast}>
              {CHROMECAST_LABEL}
            </Button>
          )}
          {shown.step === 'code' && (
            <CodeForm shown={shown} code={code} key={String(shown.wrong)} />
          )}
          <Button
            variant={shown.step === 'list' ? 'quiet' : 'secondary'}
            onClick={cancel}
          >
            {OUT[shown.step] ?? 'Cancelar'}
          </Button>
        </div>
      </ModalDialog>
    </Suspense>
  )
}
