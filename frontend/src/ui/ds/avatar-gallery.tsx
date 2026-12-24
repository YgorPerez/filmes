import { avatarGroups, avatarImage } from '@filmes/finder/avatars'
import { Avatar } from './avatar'
import { CHOSEN_CHECKED } from './button-class'

// The Avatar gallery under Perfil (#1951): one radio per Avatar, in its group (Bichos, Retratos), and her initial
// first, which takes the chosen Avatar off. Radios in a form, so the remote and the keyboard reach each one and the
// form sends `avatar` as any other field: the id, or empty for the initial.

const TILE = `flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-transparent p-2 text-caption text-fg-2 has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-brand-ink hover:border-line ${CHOSEN_CHECKED}`

/** What the initial option needs of her. */
interface Person {
  readonly color: number
  readonly initial: string
  readonly name: string
}

/** Her at the size of the gallery: with an Avatar, or her initial. */
export function GalleryAvatar({
  person,
  avatar,
}: {
  person: Person
  avatar?: string
}) {
  return <Avatar large person={{ ...person, ...(avatar && { id: avatar }) }} />
}

export function AvatarGallery({
  person,
  current,
  name = 'avatar',
}: {
  person: Person
  /** Her Avatar's id now; none, or one the gallery lacks, checks the initial. */
  current?: string
  name?: string
}) {
  const chosen = avatarImage(current, 'svg') ? current : ''
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-title-s">Sem avatar</legend>
        <div className="flex flex-wrap gap-2">
          <label className={TILE}>
            <input
              type="radio"
              name={name}
              value=""
              defaultChecked={chosen === ''}
              className="sr-only"
            />
            <span aria-hidden="true">
              <GalleryAvatar person={person} />
            </span>
            Só a inicial
          </label>
        </div>
      </fieldset>
      {avatarGroups().map(({ group, title, avatars }) => (
        <fieldset key={group} className="flex flex-col gap-2">
          <legend className="text-title-s">{title}</legend>
          <div className="flex flex-wrap gap-2">
            {avatars.map((avatar) => (
              <label key={avatar.id} className={TILE}>
                <input
                  type="radio"
                  name={name}
                  value={avatar.id}
                  defaultChecked={chosen === avatar.id}
                  className="sr-only"
                />
                <span aria-hidden="true">
                  <GalleryAvatar person={person} avatar={avatar.id} />
                </span>
                {avatar.name}
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}
