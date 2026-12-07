import { profilePath } from '#/content/moderation-form'
import { FlagDialog, ModerationDialog } from './flag-dialog'
import { MODERATION, targetSubject } from './moderation.copy'

// Denunciar and Bloquear on a Perfil (#604, map #459; quiet buttons beside
// Seguir in #993), for the Perfil page (#594) to place in one line:
//
//   <ProfileModeration profile={{ handle, name }} viewer={viewer} />
//
// Nothing for nobody logged in, nor on her own Perfil. Desbloquear is in
// Amigos, Bloqueados (`blocked-people.tsx`): once blocked, the Perfil is
// gone for her, both ways.

export function ProfileModeration({
  profile,
  viewer,
}: {
  profile: { handle: string; name: string }
  /** The logged-in Pessoa, null for nobody. */
  viewer: string | null
}) {
  if (viewer === null || viewer === profile.handle) return null
  const back = profilePath(profile.handle)
  const target = `profile:${profile.handle}`
  const { block } = MODERATION
  return (
    <div className="-ml-2 flex flex-wrap gap-1">
      <FlagDialog
        target={target}
        subject={targetSubject(target, profile.name)}
        back={back}
      />
      <ModerationDialog
        open={block.open}
        icon="block"
        title={block.title(profile.name)}
        lead={block.lead(profile.name)}
        back={back}
        submit={block.confirm}
        sending={block.sending}
        danger
      >
        <input type="hidden" name="acao" value="bloquear" />
        <input type="hidden" name="perfil" value={profile.handle} />
      </ModerationDialog>
    </div>
  )
}
