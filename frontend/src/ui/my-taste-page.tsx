import type { MyTastePart } from '#/content/my-taste-tabs'
import { importsPath } from '#/content/paths'
import { readProblemParam } from '#/content/person-action'
import { BlockedPeople } from './blocked-people'
import { ChoiceSettingsLink } from './choice-settings'
import { GuestTasteInvite } from './guest-link'
import { GUEST_IMPORT } from './guest-link.copy'
import { HiddenNotice } from './hidden-notice'
import { ModerationStatus } from './moderation-status'
import { MyDataDownload } from './my-data'
import { RestorePackage } from './my-data-restore'
import type { MyTasteData, MyTasteSearch } from './my-taste-queries'
import { PersonScreen } from './person'
import { ProfileSwitch } from './profile-switch'
import { ProgramList } from './programs'
import { StremioSection } from './stremio'

// Meu gosto (map #218), the logged-in Dono's own Pessoa page, in two tabs
// (#926, #1419): Gosto (her glance, Favoritos, Notas, taste and Programas)
// and O que você disse (her Vetos, Declarados and Relatos, #1300); and the
// two pages Você leads to that were tabs of it (#1419): Dados e apps (the
// connector and the setup guide's leftovers, Stremio, "Seus dados" with
// its download, #605, and restore, #642) and Conta (her name, her
// Perfil's switch, #594, her browsers' Avisos, #582, who keeps her, whom
// she blocks, #604, and Excluir minha conta). Each loads only what it
// shows; the notice of her hidden Perfil is on every one.

export function MyTastePage({
  person,
  part,
  search,
  data,
}: {
  person: string
  part: MyTastePart
  search: MyTasteSearch
  data: MyTasteData
}) {
  const { feito, erro, em, campo, editar, item, perfil, programa } = search
  const { page, moderation, profile, programs, stremio, restore } = data
  return (
    <PersonScreen
      slug={person}
      page={page}
      tab={part}
      start={data.start}
      trakt={data.trakt}
      pending={data.pending}
      taste={data.taste}
      push={data.push}
      profile={
        profile && (
          <ProfileSwitch
            handle={profile.handle}
            open={profile.public}
            showHistory={profile.showHistory}
            notice={perfil}
          />
        )
      }
      notice={feito}
      refusal={erro}
      spot={em}
      problem={readProblemParam(campo)}
      editing={editar}
      saved={item}
      programs={
        <>
          <ChoiceSettingsLink />
          <ProgramList programs={programs} answer={programa} />
        </>
      }
      stremio={
        <StremioSection slug={person} panel={stremio} answer={search.stremio} />
      }
      myData={<MyDataPart search={search} restore={restore} />}
      banner={
        <Banner person={person} search={search} hidden={moderation.hidden} />
      }
    >
      <ModerationStatus
        notice={search.moderacao}
        refusal={search['moderacao-erro']}
      />
      <BlockedPeople count={moderation.blocked?.length ?? null} />
    </PersonScreen>
  )
}

/** "Seus dados": the download, with the restore under it (#605, #642). */
function MyDataPart({
  search,
  restore,
}: {
  search: MyTasteSearch
  restore: MyTasteData['restore']
}) {
  return (
    <MyDataDownload>
      <RestorePackage
        token={search.restaurar}
        preview={restore}
        done={search.restauro === 'feito'}
        refusal={search['restauro-erro']}
      />
    </MyDataDownload>
  )
}

/** On top of every part: her hidden Perfil's notice, and the invite to
 * bring her history right after she claimed a Pessoa. */
function Banner({
  person,
  search,
  hidden,
}: {
  person: string
  search: MyTasteSearch
  hidden: MyTasteData['moderation']['hidden']
}) {
  return (
    <>
      {hidden && <HiddenNotice hidden={hidden} />}
      {search.reivindicada === 1 && (
        <GuestTasteInvite
          href={importsPath(person, true)}
          lead={GUEST_IMPORT.claimedLead}
        />
      )}
    </>
  )
}
