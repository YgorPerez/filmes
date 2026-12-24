import type { ReactNode } from 'react'
import { googleLoginPath } from '#/content/paths'
import { FormButton } from './ds/button'
import { buttonClass } from './ds/button-class'
import { Option } from './ds/option'
import { BrandBar } from './outside-shell'

// The two pages of the app's sign-in with her Conta (#3198), which the server draws whole (`platform/app-sign-in.ts`):
// no route and no script, so neither weighs on the site.

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <BrandBar column="max-w-[464px]" />
      <main className="mx-auto flex w-full max-w-[464px] flex-col px-4 py-8 sm:pt-14">
        <section
          aria-labelledby="entrar-no-app"
          className="flex flex-col gap-4 rounded-lg border border-line bg-raised p-6 text-fg"
        >
          <h1
            id="entrar-no-app"
            className="text-display text-balance break-words font-stretch-condensed"
          >
            {title}
          </h1>
          {children}
        </section>
      </main>
    </div>
  )
}

/** The Casas her confirmation can connect the phone to: none for a phone already in one, null when they could not be
 * read. */
export type SignInHouseholds =
  | readonly { household: string; name: string }[]
  | null

/** The Casa named, or the one she picks (#3199). The names alone: the page has no script. */
function HouseholdStep({ households }: { households: SignInHouseholds }) {
  if (households === null)
    return (
      <p className="text-body-m text-pretty">
        Não deu para ler as suas Casas agora. Você entra só com a sua Conta e
        conecta o celular depois, em Você.
      </p>
    )
  if (!households.length) return null
  const [first] = households
  return (
    <>
      {households.length === 1 ? (
        <p className="text-pretty break-words">
          <input type="hidden" name="casa" value={first.household} />O celular
          também se conecta à sua Casa, <strong>{first.name}</strong>, e abre no
          seu perfil.
        </p>
      ) : (
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-body-m font-bold">
            A qual Casa este celular se conecta?
          </legend>
          {households.map(({ household, name }) => (
            <Option
              key={household}
              type="radio"
              shape="row"
              name="casa"
              value={household}
              required
            >
              <span className="break-words">{name}</span>
            </Option>
          ))}
        </fieldset>
      )}
      <p className="text-body-m text-pretty text-fg-2">
        Quem usar este celular poderá ver as sugestões de cada pessoa da Casa e
        registrar filmes e notas em nome dela. Dá para desconectar nos Ajustes
        técnicos da Casa.
      </p>
    </>
  )
}

/** Who she is on the site and the one confirmation. `address` is this very page: the form posts to it, and another
 * Google account comes back to it. */
export function AppSignIn({
  name,
  person,
  address,
  households,
}: {
  name: string
  person: string
  address: string
  households: SignInHouseholds
}) {
  return (
    <Card title="Entrar no app do Finder?">
      <p className="text-pretty break-words">
        Você entra no aplicativo como <strong>{name}</strong> (@{person}).
      </p>
      <p className="text-body-m text-pretty text-fg-2">
        Só continue se foi você que tocou em “Continuar com a minha Conta” no
        Finder deste celular.
      </p>
      <form method="post" action={address} className="flex flex-col gap-4">
        <input type="hidden" name="pessoa" value={person} />
        <HouseholdStep households={households} />
        <div className="flex flex-wrap gap-2">
          <FormButton type="submit">Continuar</FormButton>
          <a
            href={googleLoginPath(address)}
            className={buttonClass({ variant: 'secondary' })}
          >
            Usar outra Conta
          </a>
        </div>
      </form>
    </Card>
  )
}

/** Where the return lands. Chrome loads it behind the app as well, so it cannot say that the app did not open. */
export function AppReturn() {
  return (
    <Card title="Volte ao Finder">
      <p className="text-pretty">
        O aplicativo abre sozinho, com a sua Conta. Se ele não abriu, toque lá
        em “Usar um código”: ele mostra o código e abre a página onde você o
        confirma.
      </p>
    </Card>
  )
}
