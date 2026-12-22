import type { HouseholdList, HouseholdScreen, NewHousehold } from '../household'

// The Casas the households' screen stories (#2723) show: what the engine reads
// of the fixture (`tests/fixture/`) as Bruno sees it, the Casa do Bruno with
// Iara and Teo.

type Props<C extends (props: never) => unknown> = Parameters<C>[0]

export const HOUSEHOLDS: Props<typeof HouseholdList>['households'] = [
  {
    household: 'casa-do-bruno',
    name: 'Casa do Bruno',
    members: [
      {
        person: 'bruno',
        name: 'Bruno',
        owner: true,
      },
      {
        person: 'iara',
        name: 'Iara',
        owner: false,
      },
      {
        person: 'teo',
        name: 'Teo',
        owner: false,
      },
    ],
  },
]

export const NEW_HOUSEHOLD_PEOPLE: Props<typeof NewHousehold>['people'] = [
  {
    person: 'iara',
    name: 'Iara',
    owner: false,
  },
  {
    person: 'quim',
    name: 'Quim',
    owner: false,
  },
  {
    person: 'rosa',
    name: 'Rosa',
    owner: false,
  },
  {
    person: 'teo',
    name: 'Teo',
    owner: false,
  },
  {
    person: 'vera',
    name: 'Vera',
    owner: true,
  },
]

export const HOUSEHOLD: Props<typeof HouseholdScreen>['household'] = {
  household: 'casa-do-bruno',
  name: 'Casa do Bruno',
  members: [
    {
      person: 'bruno',
      name: 'Bruno',
      owner: true,
    },
    {
      person: 'iara',
      name: 'Iara',
      owner: false,
    },
    {
      person: 'teo',
      name: 'Teo',
      owner: false,
    },
  ],
  createdBy: 'Bruno',
  createdOn: '2026-11-01',
  others: [
    {
      person: 'quim',
      name: 'Quim',
      owner: false,
    },
    {
      person: 'rosa',
      name: 'Rosa',
      owner: false,
    },
    {
      person: 'vera',
      name: 'Vera',
      owner: true,
    },
  ],
  defaults: {},
  services: {
    chosen: [],
    offered: null,
  },
  debrid: null,
  deepl: null,
  openSubtitles: null,
  access: {
    opened: true,
    status: null,
  },
  tvs: [],
  history: {
    sessions: [],
    satisfaction: [],
    reviewYears: [2025],
  },
}

/** The same Casa with every service set up and a TV paired. */
export const CONFIGURED_HOUSEHOLD: typeof HOUSEHOLD = {
  ...HOUSEHOLD,
  access: {
    opened: true,
    status: { identifier: 'sala-azul', configuredOn: '20 nov 2026' },
  },
  debrid: { service: 'torbox', configuredOn: '2026-11-12', torrentio: false },
  deepl: { configuredOn: '2026-11-14' },
  openSubtitles: { username: 'casa-do-bruno', configuredOn: '2026-11-15' },
  tvs: [
    {
      id: 'tv-da-sala-4f2a',
      name: 'TV da sala',
      pairedOn: '2026-11-10',
      target: true,
    },
  ],
}

export const DEFAULT_CHOICES: NonNullable<
  Props<typeof HouseholdScreen>['defaults']
>['choices'] = {
  moods: [
    'leve',
    'pra rir',
    'tenso',
    'romântico',
    'pra chorar',
    'pra pensar',
    'assustador',
    'ação',
    'sombrio',
    'conhecido',
    'desconhecido',
  ],
  noMoods: [
    'leve',
    'pra rir',
    'tenso',
    'romântico',
    'pra chorar',
    'pra pensar',
    'assustador',
    'ação',
    'sombrio',
  ],
  sliders: [
    {
      name: 'popularity',
      label: 'Conhecido ↔ Desconhecido',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'bem conhecido',
          value: 2,
        },
        {
          step: 2,
          label: 'conhecido',
          value: 1,
        },
        {
          step: 3,
          label: 'tanto faz',
          value: 0,
        },
        {
          step: 4,
          label: 'desconhecido',
          value: -1,
        },
        {
          step: 5,
          label: 'bem desconhecido',
          value: -2,
        },
      ],
    },
    {
      name: 'tone',
      label: 'Leve ↔ Pesado',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'bem leve',
          value: 2,
        },
        {
          step: 2,
          label: 'mais leve',
          value: 1,
        },
        {
          step: 3,
          label: 'tanto faz',
          value: 0,
        },
        {
          step: 4,
          label: 'mais pesado',
          value: -1,
        },
        {
          step: 5,
          label: 'bem pesado',
          value: -2,
        },
      ],
    },
    {
      name: 'era',
      label: 'Novo ↔ Clássico',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'de 2015 pra cá',
          value: 2,
        },
        {
          step: 2,
          label: 'de 2000 pra cá',
          value: 1,
        },
        {
          step: 3,
          label: 'tanto faz',
          value: 0,
        },
        {
          step: 4,
          label: 'até 1999',
          value: -1,
        },
        {
          step: 5,
          label: 'até 1979',
          value: -2,
        },
      ],
    },
    {
      name: 'request',
      label: 'Pedido ↔ Gosto',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'mais o pedido',
          value: 2,
        },
        {
          step: 2,
          label: 'pedido',
          value: 1.5,
        },
        {
          step: 3,
          label: 'equilibrado',
          value: 1,
        },
        {
          step: 4,
          label: 'gosto',
          value: 0.5,
        },
        {
          step: 5,
          label: 'mais o gosto',
          value: 0.25,
        },
      ],
    },
    {
      name: 'acclaim',
      label: 'Aclamado ↔ Tanto faz',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'bem aclamado',
          value: 2,
        },
        {
          step: 2,
          label: 'mais aclamado',
          value: 1.5,
        },
        {
          step: 3,
          label: 'normal',
          value: 1,
        },
        {
          step: 4,
          label: 'menos aclamado',
          value: 0.5,
        },
        {
          step: 5,
          label: 'tanto faz',
          value: 0,
        },
      ],
    },
    {
      name: 'fairness',
      label: 'Justo com o grupo ↔ Maioria',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'bem justo',
          value: 2,
        },
        {
          step: 2,
          label: 'mais justo',
          value: 1.5,
        },
        {
          step: 3,
          label: 'equilibrado',
          value: 1,
        },
        {
          step: 4,
          label: 'mais a maioria',
          value: 0.5,
        },
        {
          step: 5,
          label: 'a maioria',
          value: 0,
        },
      ],
    },
    {
      name: 'discovery',
      label: 'Conhecido do gosto ↔ Descoberta',
      defaultStep: 3,
      steps: [
        {
          step: 1,
          label: 'só o conhecido',
          value: 0,
        },
        {
          step: 2,
          label: '10% de apostas',
          value: 0.1,
        },
        {
          step: 3,
          label: '20% de apostas',
          value: 0.2,
        },
        {
          step: 4,
          label: '40% de apostas',
          value: 0.4,
        },
        {
          step: 5,
          label: '60% de apostas',
          value: 0.6,
        },
      ],
    },
  ],
}
