import { PEOPLE_FOLDER } from '../../people/people.ts'
import { byPerson, type MyDataKind } from './kind.ts'

export const people: MyDataKind = {
  kind: 'people',
  prefix: PEOPLE_FOLDER,
  about:
    'people/: o arquivo de cada Pessoa que é sua (a sua e as que só você cuida), com Notas, Vetos, Declarados, Relatos, Como o app escolhe e a lista do que já viu.',
  owns: byPerson(PEOPLE_FOLDER),
}
