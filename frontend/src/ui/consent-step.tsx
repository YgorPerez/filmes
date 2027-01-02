import { forgetFiles } from '@filmes/finder/forget-links'
import { useQueryClient } from '@tanstack/react-query'
import { browserStorage } from '@filmes/finder/settings'
import { Checkbox } from './shadcn/checkbox'
import type { ConsentStep as Step } from '@filmes/engine'
import type { ConsentStepPage } from '#/content/consent'
import { CONSENT_DELETION_PAGE, MY_DATA_ZIP } from '#/content/paths'
import { Alert } from './ds/notice'
import { Option, OptionHint } from './ds/option'
import { buttonClass } from './ds/button-class'
import { Button, AppLink } from './ds/button'
import { Icon } from './ds/icons'
import { BrandBar } from './brand-bar'
import { SiteFooter } from './feed'
import { PRIVACY_PATH, TERMS_PATH } from '#/content/terms'

// `/aceite` (#2534): one card, as `/entrar`'s, with a required box per
// choice of the sign-up step and the one button. A plain form: the server
// records the step and goes on to the page she came for. Each choice is a
// row of `CHOICES`, in the order the page asks, and the page shows only the
// ones her Conta still lacks: a Conta of before #2535 is asked only whether
// her Perfil is public or private, with nothing marked for her.
// Her rights over her data (LGPD art. 18) need no step: under the form, she
// downloads her data or deletes her Conta without accepting, or leaves.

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
        <AppLink href={TERMS_PATH} className="underline">
          Termos de Uso
        </AppLink>{' '}
        e a{' '}
        <AppLink href={PRIVACY_PATH} className="underline">
          Política de Privacidade
        </AppLink>
        .
      </>
    ),
  },
} as const

const ORDER: readonly Step[] = ['adult', 'terms', 'visibility']

/** A required box to tick. */
function Box({ choice }: { choice: Exclude<Step, 'visibility'> }) {
  const { name, label } = CHOICES[choice]
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1 text-body-m text-pretty">
      <Checkbox name={name} value="sim" required />
      <span>{label()}</span>
    </label>
  )
}

/** The Visibilidade (#2535): public or private, nothing marked; one choice
 * for the Perfil and the Histórico. Each says what the others see. */
const VISIBILITIES = [
  [
    'publico',
    'Perfil público',
    'Qualquer pessoa abre o seu Perfil e vê o que você viu, com as suas Notas.',
  ],
  [
    'privado',
    'Perfil privado',
    'Os outros não abrem o seu Perfil nem seguem você. Quem é da sua Casa ainda pode entrar como você e ver o que você viu.',
  ],
] as const

function VisibilityChoice() {
  return (
    <fieldset className="flex flex-col gap-2 pt-2">
      <legend className="mb-2 text-body-m font-bold">
        Quem vê o seu Perfil?
      </legend>
      {VISIBILITIES.map(([value, title, hint]) => (
        <Option
          key={value}
          type="radio"
          shape="row"
          name="perfil"
          value={value}
          required
        >
          <span className="flex flex-col">
            <span>{title}</span>
            <OptionHint>{hint}</OptionHint>
          </span>
        </Option>
      ))}
      <p className="text-caption text-fg-2">
        Você muda isso quando quiser em Ajustes, na Conta.
      </p>
    </fieldset>
  )
}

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
          <ConsentForm step={step} back={back} />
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
  const { title, text } = introOf(step)
  return (
    <>
      <h1
        id="aceite"
        className="text-display text-balance font-stretch-condensed"
      >
        {title}
      </h1>
      {refused ? (
        <Alert>Responda cada item para continuar.</Alert>
      ) : (
        <p className="text-balance">{text}</p>
      )}
    </>
  )
}

/** What the page opens with: the first sign-up, new Termos, or only the
 * Visibilidade for a Conta of before it. */
function introOf({ name, missing }: ConsentStepPage) {
  if (missing.includes('adult'))
    return {
      title: 'Antes de começar',
      text: `${name}, o Finder é para quem tem 18 anos ou mais. Confirme para continuar.`,
    }
  if (missing.includes('terms'))
    return {
      title: 'Os Termos mudaram',
      text: `${name}, leia a versão nova e confirme para continuar.`,
    }
  return {
    title: 'O seu Perfil',
    text: `${name}, escolha quem vê o seu Perfil para continuar.`,
  }
}

function ConsentForm({ step, back }: { step: ConsentStepPage; back?: string }) {
  const asked = ORDER.filter((choice) => step.missing.includes(choice))
  return (
    <form method="post" action="/auth/aceite" className="flex flex-col gap-4">
      {back && <input type="hidden" name="voltar" value={back} />}
      <input type="hidden" name="termos" value={step.terms} />
      <div className="flex flex-col gap-1">
        {asked.map((choice) =>
          choice === 'visibility' ? (
            <VisibilityChoice key={choice} />
          ) : (
            <Box key={choice} choice={choice} />
          ),
        )}
      </div>
      <Button type="submit" className="sm:self-start">
        Continuar
      </Button>
    </form>
  )
}

/** Her data without accepting anything (LGPD art. 18), and the way out. */
function DataRights() {
  const client = useQueryClient()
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
          className={buttonClass({ variant: 'danger' })}
        >
          <Icon name="trash" size={20} />
          Excluir minha conta
        </a>
      </div>
      <form
        method="post"
        action="/auth/logout"
        onSubmit={async (event) => {
          event.preventDefault()
          const form = event.currentTarget
          await forgetFiles(browserStorage())
          form.submit()
          client.clear()
        }}
      >
        <Button type="submit" variant="quiet">
          Sair
        </Button>
      </form>
    </div>
  )
}
