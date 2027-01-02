import { forgetFiles } from '@filmes/finder/forget-links'
import { browserStorage } from '@filmes/finder/settings'
import { useQueryClient } from '@tanstack/react-query'
import { useLocation } from '@tanstack/react-router'
import { useEffect } from 'react'
import { changeSiteProfile } from '#/content/profile-change'
import {
  isOwnProfileRefusal,
  type OwnProfileRefusal,
} from '#/content/own-profile-path'
import { buttonClass } from './ds/button-class'
import { Alert } from './ds/notice'
import { ProfileMenuPanel } from './ds/profile-menu-panel'
import type {
  MenuFace,
  MenuRead,
  ProfileMenuProps,
} from './ds/profile-menu-props'
import { Page } from './lost-page-frame'
import { leaving, useProfileFollow } from './profile-follow'
import { loadFaces } from '#/content/profile-faces'

// Signed in, with nobody's profile open (#3678): "Quem vai assistir?" in the place of whatever page she asked for. And
// the page of who signed in, asked for in someone else's profile: her own first (`routes/voltar.tsx`).

const REFUSALS: Record<OwnProfileRefusal, string> = {
  conta: 'Essa é outra conta do Google. O PIN continua o mesmo.',
  google: 'O Google não confirmou. O PIN continua o mesmo.',
  expirou: 'O pedido passou do prazo. Peça de novo em “Esqueci o PIN”.',
}

/** What the pages here draw: the menu's faces, and which is hers. */
type Faces = MenuRead & { own: MenuFace | null }

/** Every face; hers alone when she is in no Casa. */
const everyone = ({ own, households }: Faces): MenuRead => ({
  households: households.length ? households : onlyOf(own),
})
const onlyOf = (own: MenuFace | null) =>
  own ? [{ id: '', name: own.name, faces: [own] }] : []

type FacesProps = {
  load: () => Promise<Faces>
  change: ProfileMenuProps['change']
}

/** The faces in a page; `read` picks which, kept apart as `readAs`. */
function PageFaces({
  read,
  readAs,
  load,
  change,
}: FacesProps & { read: (faces: Faces) => MenuRead; readAs: string }) {
  return (
    <div className="w-full max-w-96">
      <ProfileMenuPanel
        readAs={readAs}
        viewers={[]}
        households={[]}
        load={async () => read(await load())}
        change={change}
        forgotHref="/auth/pin"
        close={() => {}}
        focus={false}
      />
    </div>
  )
}

function SignOut() {
  const client = useQueryClient()
  return (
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
      <button type="submit" className={buttonClass({ variant: 'secondary' })}>
        Sair
      </button>
    </form>
  )
}

/** The picker at the address she asked for, where who signed in goes on. */
export default function ProfilePicker() {
  useProfileFollow('')
  // A page of the profile that closed is still around this one.
  useEffect(() => {
    if (document.documentElement.dataset['profile']) window.location.reload()
  }, [])
  const { pathname, searchStr } = useLocation()
  // Why "Esqueci o PIN" came back here.
  const recusa = new URLSearchParams(searchStr).get('recusa')
  return (
    <WhoWatches
      load={loadFaces}
      change={leaving(changeSiteProfile(pathname + searchStr))}
      refusal={
        pathname === '/voltar' && isOwnProfileRefusal(recusa)
          ? recusa
          : undefined
      }
    />
  )
}

export function WhoWatches({
  refusal,
  ...faces
}: FacesProps & { refusal?: OwnProfileRefusal | undefined }) {
  return (
    <Page title="Quem vai assistir?">
      {refusal && <Alert>{REFUSALS[refusal]}</Alert>}
      <PageFaces readAs="everyone" read={everyone} {...faces} />
      <SignOut />
    </Page>
  )
}

/** In `name`'s profile, asked for a page of who signed in. */
export function BackToOwn({
  name,
  refusal,
  ...faces
}: FacesProps & { name: string; refusal?: OwnProfileRefusal | undefined }) {
  return (
    <Page
      title="Volte para o seu perfil"
      lead={`Esta página é de quem entrou com a conta Google, e o perfil aberto é o de ${name}.`}
    >
      {refusal && <Alert>{REFUSALS[refusal]}</Alert>}
      <PageFaces
        readAs="own"
        read={({ own }) => ({ households: onlyOf(own) })}
        {...faces}
      />
      <a href="/" className={buttonClass({ variant: 'quiet' })}>
        Continuar no perfil de {name}
      </a>
    </Page>
  )
}
