import type { ConsentStepPage } from '#/content/consent'
import { CONSENT_DELETION_PAGE, MY_DATA_ZIP } from '#/content/paths'
import { Alert } from './ds/notice'
import { buttonClass } from './ds/button-class'
import { BrandBar } from './outside-shell'
import { SiteFooter } from './feed'

// `/aceite` (#2534): one card, as `/entrar`'s, with a required box per
// choice of the sign-up step and the one button. A plain form: the server
// records the step and goes on to the page she came for. Each choice is a
// row of `CHOICES`, in the order the page asks; #2535 adds the next one.
// Her rights over her data (LGPD art. 18) need no step: under the form, she
// downloads her data or deletes her Conta without accepting, or leaves.

const TERMS_PATH = '/termos'
const PRIVACY_PATH = '/privacidade'

const CHOICES = {
  adult: {
    name: 'adulto',
    label: () => <>Tenho 18 anos ou mais.</>,
  },
  terms: {
    name: 'aceito',
    label: () => (
      <>
        Li e aceito os{' '}
        <a href={TERMS_PATH} className="underline">
          Termos de Uso
        </a>{' '}
        e a{' '}
        <a href={PRIVACY_PATH} className="underline">
          Política de Privacidade
        </a>
        .
      </>
    ),
  },
} as const

const ORDER = ['adult', 'terms'] as const

export function ConsentStep({
  step,
  back,
  refused,
}: {
  step: ConsentStepPage
  back?: string
  refused: boolean
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column="max-w-[464px]" />
      <main className="mx-auto flex w-full max-w-[464px] flex-col gap-8 px-4 py-8 sm:pt-14">
        <section
          aria-labelledby="aceite"
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          <StepIntro step={step} refused={refused} />
          <ConsentForm terms={step.terms} back={back} />
          <DataRights />
        </section>
      </main>
      <SiteFooter width="card" />
    </div>
  )
}

function StepIntro({
  step,
  refused,
}: {
  step: ConsentStepPage
  refused: boolean
}) {
  const again = !step.missing.includes('adult')
  return (
    <>
      <h1
        id="aceite"
        className="text-display text-balance font-stretch-condensed"
      >
        {again ? 'Os Termos mudaram' : 'Antes de começar'}
      </h1>
      {refused ? (
        <Alert>Marque cada caixa para continuar.</Alert>
      ) : (
        <p className="text-balance">
          {again
            ? `${step.name}, leia a versão nova e confirme para continuar.`
            : `${step.name}, o Finder é para quem tem 18 anos ou mais. Confirme para continuar.`}
        </p>
      )}
    </>
  )
}

function ConsentForm({ terms, back }: { terms: number; back?: string }) {
  return (
    <form method="post" action="/auth/aceite" className="flex flex-col gap-4">
      {back && <input type="hidden" name="voltar" value={back} />}
      <input type="hidden" name="termos" value={terms} />
      <div className="flex flex-col gap-1">
        {ORDER.map((choice) => {
          const { name, label } = CHOICES[choice]
          return (
            <label
              key={choice}
              className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-body-m text-pretty"
            >
              <input
                type="checkbox"
                name={name}
                value="sim"
                required
                className="mt-0.5 size-5 shrink-0 accent-brand"
              />
              <span>{label()}</span>
            </label>
          )
        })}
      </div>
      <button
        type="submit"
        className={buttonClass({ className: 'sm:self-start' })}
      >
        Continuar
      </button>
    </form>
  )
}

/** Her data without accepting anything (LGPD art. 18), and the way out. */
function DataRights() {
  return (
    <div className="flex flex-col gap-3 border-t border-line pt-4">
      <p className="text-body-m text-fg-2 text-pretty">
        Sem aceitar, você ainda pode baixar os seus dados ou excluir a sua
        Conta.
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={MY_DATA_ZIP}
          download
          className={buttonClass({ variant: 'secondary' })}
        >
          Baixar meus dados
        </a>
        <a
          href={CONSENT_DELETION_PAGE}
          className={buttonClass({ variant: 'quiet' })}
        >
          Excluir minha conta
        </a>
      </div>
      <form method="post" action="/auth/logout">
        <button type="submit" className={buttonClass({ variant: 'quiet' })}>
          Sair
        </button>
      </form>
    </div>
  )
}
