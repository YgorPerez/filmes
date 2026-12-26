// The menu of the face (#3671): whose profile is open, the faces of the Casa
// and what comes after them. The words, the order and what a tap does, the
// same on the phone, the TV and the site; each draws it in its own shape.

type Face = { person: string; name: string; locked?: boolean }

/** Who is watching, as a sentence says them. */
export const names = (list: readonly Pick<Face, 'name'>[]) =>
  list
    .map(({ name }) => name)
    .join(', ')
    .replace(/, ([^,]*)$/, ' e $1')

/** What comes after the faces. */
export const MENU_ROWS = {
  group: { id: 'group', label: 'Assistir em grupo' },
  add: {
    id: 'add',
    label: 'Adicionar alguém à Casa',
    detail: 'Cada pessoa assiste com o próprio perfil',
  },
  create: {
    id: 'create',
    label: 'Criar uma Casa',
    detail: 'No navegador, já com a sua Conta',
  },
  connect: {
    id: 'connect',
    label: 'Conectar este celular a uma Casa',
    detail: 'Para assistir com o seu perfil',
  },
} as const

export const CONNECT_ROW = MENU_ROWS.connect

export type ProfileMenuRow = keyof typeof MENU_ROWS

/** What the face does, under her name in the TV's open menu. */
export const CHANGE_PROFILE = 'Trocar perfil'

/** What the face is called: it opens the menu. */
export const faceLabel = (viewers: readonly Pick<Face, 'name'>[]) =>
  viewers.length
    ? `Perfil de ${names(viewers)}, trocar perfil`
    : 'Escolher perfil'

/** The menu's title: who watches now, by name outside a Casa. */
export const menuTitle = (
  viewers: readonly Pick<Face, 'name'>[],
  casa = true,
) => {
  if (!viewers.length) return 'Quem vai assistir?'
  if (!casa) return names(viewers)
  return `${names(viewers)} ${viewers.length > 1 ? 'estão assistindo' : 'está assistindo'}`
}

/** What the menu shows. `profiles` in the order of "Quem vai assistir?", so
 * each face keeps its place; `casa`: she is in one. */
export function profileMenu<P extends Face>({
  profiles,
  viewers,
  casa,
}: {
  profiles: readonly P[]
  viewers: readonly Face[]
  casa: boolean
}) {
  return {
    title: menuTitle(viewers, casa),
    faces: profiles.map((profile) => ({
      profile,
      inUse: viewers.some(({ person }) => person === profile.person),
    })),
    rows: !casa
      ? [MENU_ROWS.create, MENU_ROWS.connect]
      : profiles.length > 1
        ? [MENU_ROWS.group]
        : [MENU_ROWS.add],
  }
}

/** What a tap on a face does. A PIN is asked at every change, also of one of
 * a group who goes on alone. */
export function pressedFace(
  profile: Face,
  viewers: readonly Pick<Face, 'person'>[],
): 'stay' | 'pin' | 'change' {
  if (viewers.length === 1 && viewers[0]!.person === profile.person)
    return 'stay'
  return profile.locked ? 'pin' : 'change'
}
