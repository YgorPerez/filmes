import { useState, type ReactNode } from 'react'
import { ENTER_WORDS as WORDS } from '@filmes/finder/household-page'
import { HouseholdSignIn } from '@filmes/finder/screens'
import {
  askHousehold,
  type HouseholdLinkShown,
  type HouseholdPassword,
} from '#/content/household-share'
import { Button } from './ds/button'
import { FoldRow } from './ds/fold-row'
import { Alert } from './ds/notice'
import { RequiredField } from './household-field'
import type { HouseholdPage } from './household-view'
import { ShareButton } from './share-button'

// Entrar na Casa (#3205, spec #3166, D31), the first part of the Casa's
// Ajustes técnicos: its identifier, its password behind Mostrar, a link and
// a QR that enter with nothing to type, and the form behind Mudar. The page
// comes without the password and the link: each is asked for when she taps,
// and is gone when she leaves.

const read = async (casa: string): Promise<HouseholdPassword | null> => {
  const asked = await askHousehold('senha', { casa })
  return 'ok' in asked ? asked.ok : null
}

/** `refused`: the login did not save, so its form comes back open. */
export function HouseholdAccess({
  household: { household: slug, name, access },
  refused,
}: {
  household: HouseholdPage
  refused: boolean
}) {
  const status = access.opened ? access.status : null
  return (
    <section
      id="acesso"
      aria-labelledby="acesso-titulo"
      className="flex scroll-mt-4 flex-col gap-2"
    >
      <h2 id="acesso-titulo" className="text-title-m">
        {WORDS.title}
      </h2>
      {!access.opened && <Alert>{WORDS.failed}</Alert>}
      {access.opened && !status && (
        <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
          {WORDS.none}
        </p>
      )}
      {status && (
        <>
          <ul className="overflow-hidden rounded-md border border-line bg-raised">
            {status.identifier && (
              <Row label={WORDS.identifier} value={status.identifier}>
                <CopyButton
                  label={WORDS.copy}
                  text={async () => status.identifier ?? null}
                />
              </Row>
            )}
            <Password slug={slug} readable={status.password === true} />
          </ul>
          <HouseholdLink
            slug={slug}
            name={name}
            until={status.linkUntil}
            readable={status.password === true && !!status.identifier}
          />
        </>
      )}
      <FoldRow
        summary={status ? WORDS.change : WORDS.create}
        rule={false}
        open={refused}
      >
        <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
          {WORDS.rules} {status && WORDS.ends}
        </p>
        <LoginForm household={slug} identifier={status?.identifier} />
      </FoldRow>
    </section>
  )
}

function Row({
  label,
  value,
  children,
}: {
  label: string
  value: ReactNode
  children?: ReactNode
}) {
  return (
    <li className="flex min-h-14 items-center gap-3 py-2.5 pr-2 pl-4 not-first:border-t not-first:border-line">
      <div className="min-w-0 flex-1">
        <p className="text-caption text-fg-2">{label}</p>
        <p className="mt-0.5 text-title-s wrap-anywhere whitespace-pre-wrap">
          {value}
        </p>
      </div>
      {children}
    </li>
  )
}

/** The password behind Mostrar, or that it has to be saved again. */
function Password({ slug, readable }: { slug: string; readable: boolean }) {
  const [shown, setShown] = useState<string | null>(null)
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready')
  if (!readable)
    return (
      <Row
        label={WORDS.password}
        value={<span className="text-body-m">{WORDS.again}</span>}
      />
    )
  const show = async () => {
    setState('busy')
    const found = await read(slug)
    setShown(found?.password ?? null)
    setState(found ? 'ready' : 'failed')
  }
  return (
    <>
      <Row
        label={WORDS.password}
        value={shown ?? <span aria-hidden>••••••••</span>}
      >
        <Button
          type="button"
          variant="quiet"
          disabled={state === 'busy'}
          onClick={() => (shown === null ? void show() : setShown(null))}
        >
          {shown === null ? WORDS.show : WORDS.hide}
          <span className="sr-only"> {WORDS.password.toLowerCase()}</span>
        </Button>
      </Row>
      {state === 'failed' && (
        <li className="px-4 pb-3">
          <Alert>{WORDS.failed}</Alert>
        </li>
      )}
    </>
  )
}

/** Puts on the clipboard a text that may still have to be asked for. Safari
 * only takes one of those as a promise, inside the tap. */
async function copyLater(text: Promise<string>) {
  if (typeof ClipboardItem === 'undefined')
    return navigator.clipboard.writeText(await text)
  const blob = text.then((value) => new Blob([value], { type: 'text/plain' }))
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': blob })])
}

function CopyButton({
  label,
  text,
}: {
  label: string
  text: () => Promise<string | null>
}) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready')
  const copy = async () => {
    try {
      await copyLater(
        text().then((value) => {
          if (value === null) throw new Error('nothing to copy')
          return value
        }),
      )
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <Button type="button" variant="quiet" onClick={() => void copy()}>
        {state === 'copied' ? WORDS.copied : label}
      </Button>
      <p
        role="status"
        className={state === 'failed' ? 'text-caption text-error' : 'sr-only'}
      >
        {state === 'copied' && WORDS.copied}
        {state === 'failed' && WORDS.failed}
      </p>
    </>
  )
}

/** The link while it is on screen, and what she asks about it. */
function useHouseholdLink(slug: string) {
  const [link, setLink] = useState<HouseholdLinkShown | null>(null)
  const [state, setState] = useState<'ready' | 'busy' | 'failed' | 'cancelled'>(
    'ready',
  )
  // The page still says what it was opened with.
  const [ended, setEnded] = useState(false)
  const ask = async <A extends 'compartilhar' | 'cancelar'>(action: A) => {
    setState('busy')
    const asked = await askHousehold(action, { casa: slug })
    setState('ok' in asked ? 'ready' : 'failed')
    return 'ok' in asked ? asked.ok : null
  }
  const share = async () => setLink(await ask('compartilhar'))
  const cancel = async () => {
    if (!(await ask('cancelar'))) return
    setLink(null)
    setEnded(true)
    setState('cancelled')
  }
  return { link, state, ended, share, cancel }
}

/** Compartilhar: the Link da Casa and its QR, once she asks for them. */
function HouseholdLink({
  slug,
  name,
  until,
  readable,
}: {
  slug: string
  name: string
  until: string | undefined
  readable: boolean
}) {
  const { link, state, ended, share, cancel } = useHouseholdLink(slug)
  const kept = ended ? undefined : until
  const status = {
    ready: !link && kept ? WORDS.linkOn(kept) : '',
    busy: '',
    failed: '',
    cancelled: WORDS.cancelled,
  }[state]
  const cancelButton = (
    <Button
      type="button"
      variant="danger"
      disabled={state === 'busy'}
      onClick={() => void cancel()}
    >
      {WORDS.cancel}
    </Button>
  )
  return (
    <>
      {link ? (
        <LinkPanel link={link} name={name}>
          {readable && (
            <CopyButton
              label={WORDS.copyBoth}
              text={async () => {
                const found = await read(slug)
                return found?.identifier
                  ? WORDS.both(found.identifier, found.password)
                  : null
              }}
            />
          )}
          {cancelButton}
        </LinkPanel>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            disabled={state === 'busy'}
            onClick={() => void share()}
          >
            {WORDS.share}
          </Button>
          {kept && cancelButton}
        </div>
      )}
      <p role="status" className="text-caption text-fg-2 empty:hidden">
        {status}
      </p>
      {state === 'failed' && <Alert>{WORDS.failed}</Alert>}
    </>
  )
}

function LinkPanel({
  link: { url, until, qr },
  name,
  children,
}: {
  link: HouseholdLinkShown
  name: string
  children: ReactNode
}) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-md border border-line bg-raised p-4">
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {WORDS.linkLead(until)}
      </p>
      <img
        src={`data:image/svg+xml,${encodeURIComponent(qr)}`}
        alt={WORDS.linkImage}
        className="aspect-square w-full max-w-60 rounded-md"
      />
      <ShareButton
        url={url}
        title={WORDS.shareTitle}
        text={WORDS.shareText(name)}
      />
      {children}
    </div>
  )
}

/** The Casa's identifier and a new password. */
function LoginForm({
  household,
  identifier,
}: {
  household: string
  identifier: string | undefined
}) {
  return (
    <form method="post" action="/api/casa/salvar">
      <input type="hidden" name="casa" value={household} />
      <HouseholdSignIn
        setting
        field={(name, label) => (
          <div className="mb-4">
            <RequiredField
              label={label}
              name={name}
              minLength={4}
              {...(name === 'senha'
                ? {
                    type: 'password',
                    autoComplete: 'new-password',
                    maxLength: 128,
                  }
                : {
                    autoComplete: 'username',
                    maxLength: 48,
                    pattern: '[a-zA-Z0-9\\-]{4,48}',
                    defaultValue: identifier,
                  })}
            />
          </div>
        )}
        submit={(label) => (
          <Button type="submit" variant="secondary">
            {label}
          </Button>
        )}
      />
    </form>
  )
}
