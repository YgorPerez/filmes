import type { ReactNode } from 'react'
import { Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Notice } from './ds/notice'
import { CardPage } from './card-page'
import { googleLoginPath } from '#/content/paths'
import { HouseholdStep, type SignInHouseholds } from './app-sign-in'
import { Icon } from './ds/icons'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'

// The pages a phone sees outside the app: the device login (`/oauth/device`) and the QR of Conectar celular
// (`/controle`). The server draws them whole (`platform/drawn-page.ts`): no script, and no weight on the site.

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <CardPage title="aparelho">
      <h1
        id="aparelho"
        className="text-display text-balance break-words font-stretch-condensed"
      >
        {title}
      </h1>
      {children}
    </CardPage>
  )
}

function Code({ children }: { children: string }) {
  return (
    <p className="text-display font-stretch-condensed font-bold tracking-widest tabular-nums">
      {children}
    </p>
  )
}

/** The code the app shows, typed on another device. `refused`: the one she came with is not one that waits. */
function TypeCode({ refused }: { refused: boolean }) {
  return (
    <Card title="Conectar um aplicativo ao Finder">
      {refused && (
        <Notice tone="alert">
          Esse código não existe ou já expirou. Peça um novo ao aplicativo.
        </Notice>
      )}
      <p className="text-pretty">Digite o código que o aplicativo mostrou.</p>
      <form method="get" action="/oauth/device" className="flex flex-col gap-4">
        <div className="font-ui text-fg">
          <Label htmlFor="codigo">Código</Label>
          <Input
            id="codigo"
            name="user_code"
            code="text"
            autoComplete="one-time-code"
            autoCapitalize="characters"
            required
          />
        </div>
        <Button type="submit" size="lg">
          Continuar
        </Button>
      </form>
    </Card>
  )
}

type Device = {
  client: string
  /** It asks for her own pages, not for the MCP (#2102). */
  personal: boolean
  shown: string
}

/** The code to type, or, once known, what asks for the connection and the button that logs in to allow it. */
export function DeviceLogin({
  device,
  refused,
}: {
  device: Device | null
  refused: boolean
}) {
  if (!device) return <TypeCode refused={refused} />
  return (
    <Card title="Conectar um aplicativo ao Finder">
      <p className="text-pretty break-words">
        <strong>{device.client}</strong>{' '}
        {device.personal
          ? 'quer entrar com a sua Conta, como no site: ver e mudar o seu Perfil, o seu Diário, as suas Listas e as suas Notas, agir por você em Amigos e nas Sessões, e abrir o site já com a sua Conta.'
          : 'quer usar o Finder em seu nome: ver e gravar Sessões e o gosto das Pessoas.'}
      </p>
      <p className="text-pretty">
        Confira se o código é o mesmo que o aplicativo mostra:
      </p>
      <Code>{device.shown}</Code>
      <form method="post" action="/oauth/device">
        <input type="hidden" name="user_code" value={device.shown} />
        <Button type="submit" size="lg">
          Entrar com o Google e conectar
        </Button>
      </form>
      <p className="text-body-m text-pretty text-fg-2">
        Se você não pediu isso, feche esta página.
      </p>
    </Card>
  )
}

/** The code of a phone in no Casa (#3985): who she is on the site, and the one confirmation of her Conta and her Casa.
 * `address` is this very page, where another Google account comes back to. */
export function DeviceSignIn({
  name,
  person,
  shown,
  address,
  households,
}: {
  name: string
  person: string
  shown: string
  address: string
  households: SignInHouseholds
}) {
  return (
    <Card title="Entrar no app do Finder?">
      <p className="text-pretty break-words">
        O aplicativo de um celular quer entrar como <strong>{name}</strong> (@
        {person}), com tudo o que a sua Conta abre no site.
      </p>
      <p className="text-pretty">
        Confira se o código é o mesmo que o aplicativo mostra:
      </p>
      <Code>{shown}</Code>
      <form
        method="post"
        action="/oauth/device"
        className="flex flex-col gap-4"
      >
        <input type="hidden" name="user_code" value={shown} />
        <input type="hidden" name="pessoa" value={person} />
        <HouseholdStep households={households} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit">Continuar</Button>
          <a
            href={googleLoginPath(address)}
            className={buttonClass({ variant: 'secondary' })}
          >
            Usar outra Conta
          </a>
        </div>
      </form>
      <p className="text-body-m text-pretty text-fg-2">
        Se você não pediu isso, feche esta página.
      </p>
    </Card>
  )
}

/** How the login of a device ended, and what she does next. */
export function DeviceAnswer({
  title,
  words,
  next,
}: {
  title: string
  words: string
  /** Where the step still missing is. */
  next?: { href: string; label: string }
}) {
  return (
    <Card title={title}>
      <p className="text-pretty break-words">{words}</p>
      {next && (
        <a href={next.href} className={buttonClass({ size: 'lg' })}>
          {next.label}
        </a>
      )}
    </Card>
  )
}

/** Where a phone's own camera lands on the TV's QR (#3035): the app connects the phone, this page claims nothing.
 * `code` null: the address carries none that is good. */
export function ConnectPhone({ code }: { code: string | null }) {
  if (!code)
    return (
      <Card title="Conectar o celular à TV">
        <p className="text-pretty">
          Este código não vale. Na TV, abra Você › Conectar celular e leia o QR
          de novo.
        </p>
      </Card>
    )
  return (
    <Card title="Conectar o celular à TV">
      <p className="text-pretty">
        O celular controla a TV pelo app Finder, com a mesma Casa da TV. Abra o
        app para conectar.
      </p>
      <a
        href={`finder://controle?codigo=${code}`}
        className={buttonClass({ size: 'lg' })}
      >
        Abrir no Finder
      </a>
      <details className="group rounded-md border border-line">
        <summary className="flex min-h-control cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 font-semibold select-none [&::-webkit-details-marker]:hidden">
          Não consigo abrir o Finder
          <Icon
            name="chevronDown"
            className="size-[18px] shrink-0 text-fg-2 group-open:rotate-180"
          />
        </summary>
        <div className="flex flex-col gap-2 border-t border-line p-3.5">
          <p className="text-body-m text-pretty">
            Entre no site e abra a página da Casa. Escolha Controlar TV, que com
            a sua conta fica em Ajustes técnicos › Aparelhos. Digite este
            código:
          </p>
          <Code>{code}</Code>
        </div>
      </details>
      <p className="text-body-m text-pretty text-fg-2">
        O código vale por poucos minutos e conecta um aparelho só.
      </p>
    </Card>
  )
}
