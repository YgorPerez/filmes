import {
  addHouseholdMember,
  createHousehold,
  listHouseholds,
  readHousehold,
  removeHouseholdMember,
} from '@filmes/engine'
import { z } from 'zod'
import {
  asRequestOwner,
  defineTool,
  invalidUsage,
  personName,
} from '../tool.ts'

const ACTIONS = [
  'list',
  'read',
  'create',
  'add_member',
  'remove_member',
] as const

/** A Casa's slug: never a path nor an option. */
const householdSlug = z
  .string()
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'slug da Casa, como list devolve')
  .describe(
    'list, read, add_member, remove_member: o slug da Casa (`household` de list)',
  )

export default defineTool({
  name: 'household',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    openWorldHint: false,
  },
  description:
    'As Casas do Dono: grupos de Pessoas com nome que duram entre as Sessões ("Casa da Iara", "Amigos do vôlei"). ' +
    'Uma Pessoa pode estar em várias. Só um Dono que é membro vê e cuida de uma Casa; para outro, ela não existe ' +
    '(`unknown_household`). `list` dá as Casas do Dono, ou as de `person` em que o Dono também está; `read` dá uma; ' +
    '`create` cria com `name` e `members` (o Dono entra sempre); `add_member` e `remove_member` põem e tiram `person`. ' +
    'O último Dono da Casa não sai (`invalid_usage`). Cada gravação é um commit em nome do Dono. ' +
    'Devolve a Casa (`household`, `name`, `members`, `createdBy`, `createdOn`, `defaults`) ou `households`. ' +
    '`defaults` são os padrões da Casa (os campos de um Programa: moods, noMoods, child, maxDuration, since, until, language, unseen, noSlow, noSad), ' +
    'que o `recommend` com `household` usa; o Dono os edita no app, na página da Casa.',
  input: z.object({
    action: z
      .enum(ACTIONS)
      .describe(
        'list (listar), read (ver), create (criar), add_member (pôr membro) ou remove_member (tirar membro)',
      ),
    household: householdSlug.optional(),
    name: z
      .string()
      .optional()
      .describe('create: o nome da Casa, até 60 letras'),
    members: z
      .array(personName('slug, nome ou apelido'))
      .optional()
      .describe('create: as outras Pessoas da Casa, além do Dono'),
    person: personName('slug, nome ou apelido; "dono" é o Dono')
      .optional()
      .describe(
        'list: de quem são as Casas (padrão: o Dono); add_member, remove_member: quem entra ou sai',
      ),
  }),
  run: (i) => {
    switch (i.action) {
      case 'list':
        return asRequestOwner(
          listHouseholds(i.person === undefined ? {} : { person: i.person }),
        )
      case 'create':
        return i.name === undefined
          ? invalidUsage('create precisa de name')
          : asRequestOwner(
              createHousehold({ name: i.name, members: i.members ?? [] }),
            )
      default: {
        if (i.household === undefined)
          return invalidUsage(`${i.action} precisa de household`)
        if (i.action === 'read')
          return asRequestOwner(readHousehold({ household: i.household }))
        if (i.person === undefined)
          return invalidUsage(`${i.action} precisa de person`)
        const input = { household: i.household, person: i.person }
        return asRequestOwner(
          i.action === 'add_member'
            ? addHouseholdMember(input)
            : removeHouseholdMember(input),
        )
      }
    }
  },
})
