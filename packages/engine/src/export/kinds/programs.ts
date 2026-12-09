import { byPerson, type MyDataKind } from './kind.ts'

const PREFIX = 'programs'

/** Her Programas pessoais (#634), which the restore brings back (#642). */
export const programs: MyDataKind = {
  kind: 'programs',
  prefix: PREFIX,
  about:
    'programs/: os Programas que você salvou, com os Climas e as Restrições de cada um, e os Programas do app que você excluiu.',
  owns: byPerson(PREFIX),
}
