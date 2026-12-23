import type { AskedDeed, GoogleWaitPage } from '#/content/google-wait'
import type { ConfirmRefusal } from '#/content/paths'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Alert } from './ds/notice'
import { BrandBar } from './outside-shell'

// `/confirmar` (#3203): one card, as `/entrar`'s. It says what is about to happen and which Conta has to be on Google. A
// plain form: the server starts Google with what waits, and coming back does it.

const NOT_UNDONE = 'Não dá para desfazer.'

/** The title and what happens, by what waits. */
function wordsOf(deed: AskedDeed): readonly [string, string] {
  switch (deed.kind) {
    case 'account':
      return [
        'Excluir sua conta?',
        `Sua conta e o seu gosto saem do Finder. ${NOT_UNDONE}`,
      ]
    case 'household':
      return [
        `Excluir “${deed.name}”?`,
        `A Casa sai do Finder para todos dela. ${NOT_UNDONE}`,
      ]
    case 'person':
      return [
        `Tirar ${deed.name}?`,
        `${deed.name} sai das Pessoas, com o que foi guardado aqui. ${NOT_UNDONE}`,
      ]
    case 'grant':
      return [
        `Dar acesso a ${deed.name}?`,
        `Quem entrar com ${deed.email} entra como ${deed.name}.`,
      ]
    case 'revoke':
      return [
        `Tirar o acesso de ${deed.name}?`,
        `${deed.name} deixa de entrar no Finder.`,
      ]
    case 'dropKeeper':
      return [
        `Tirar ${deed.keeper}?`,
        `${deed.keeper} deixa de cuidar de ${deed.name}.`,
      ]
    case 'link':
      return [
        `Entregar ${deed.name}?`,
        `O Finder cria um link: quem o abrir e entrar com o Google fica com ${deed.name}.`,
      ]
    case 'revokeLink':
      return [
        'Desligar o link?',
        `O link para entregar ${deed.name} deixa de valer.`,
      ]
  }
}

const REFUSALS: Record<ConfirmRefusal, string> = {
  conta: 'Essa é outra conta do Google. Nada foi alterado.',
  google: 'O Google não confirmou. Nada foi alterado.',
  expirou: 'O pedido anterior não vale mais. Este ainda espera você.',
  falha: 'O Finder recusou o pedido anterior. Este ainda espera você.',
}

export function GoogleWait({
  page,
  refusal,
}: {
  /** Null when nothing waits: the wait is over, or it is done. */
  page: GoogleWaitPage | null
  refusal?: ConfirmRefusal
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column="max-w-[464px]" />
      <main className="mx-auto flex w-full max-w-[464px] flex-col px-4 py-8 sm:pt-14">
        <section
          aria-labelledby="confirmar"
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          {page ? (
            <Asked page={page} refusal={refusal} />
          ) : (
            <Over refused={refusal === 'falha'} />
          )}
        </section>
      </main>
    </div>
  )
}

function Title({ children }: { children: string }) {
  return (
    <h1
      id="confirmar"
      className="text-display text-balance break-words font-stretch-condensed"
    >
      {children}
    </h1>
  )
}

function Asked({
  page,
  refusal,
}: {
  page: GoogleWaitPage
  refusal?: ConfirmRefusal
}) {
  const [title, text] = wordsOf(page.deed)
  return (
    <>
      <Title>{title}</Title>
      {refusal && <Alert>{REFUSALS[refusal]}</Alert>}
      <p className="text-pretty break-words">{text}</p>
      <p className="text-body-m text-pretty text-fg-2">
        Confirme com o Google que é você, {page.name} (@{page.person}). Na
        volta, o Finder termina o pedido. Ele espera 5 minutos.
      </p>
      <form
        method="post"
        action="/auth/confirmar"
        className="flex flex-wrap gap-2"
      >
        <input type="hidden" name="pedido" value={page.id} />
        <Button type="submit">Confirmar com o Google</Button>
        <AppLink
          href={page.back}
          className={buttonClass({ variant: 'secondary' })}
        >
          Cancelar
        </AppLink>
      </form>
    </>
  )
}

/** Nothing waits: five minutes went by, or it was already done. */
function Over({ refused }: { refused: boolean }) {
  return (
    <>
      <Title>
        {refused ? 'O pedido foi recusado' : 'Este pedido não vale mais'}
      </Title>
      <p className="text-pretty">
        {refused
          ? 'Nada foi alterado.'
          : 'Ele esperou mais de 5 minutos ou já terminou, e nada mais foi alterado. Se ainda precisar, peça de novo na página de antes.'}
      </p>
      <AppLink href="/" className={buttonClass({ className: 'self-start' })}>
        Ir para o início
      </AppLink>
    </>
  )
}
