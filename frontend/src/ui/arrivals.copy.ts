// The words of the Chegou page (#1176): what arrived on the Serviços of
// the Dono's Casas, by day.
import { WATCH } from './watch-providers.copy'

export const ARRIVALS = {
  title: 'Chegou',
  lead: 'Os filmes das listas de vocês que chegaram a um serviço da Casa. O filmes confere todo dia.',
  /** "Chegou na Netflix". */
  on: (service: string) => `Chegou na ${service}`,
  /** The list of services did not open: the service has no name. */
  onSome: 'Chegou a um serviço da Casa',
  /** The Casa's name, when she has more than one. */
  household: (name: string) => `em ${name}`,
  see: 'Ver o filme',
  end: 'É tudo o que chegou até agora.',
  empty: {
    /** She has no Casa. */
    noHousehold: {
      title: 'Crie uma Casa primeiro',
      body: 'O Chegou olha os serviços de uma Casa. Crie a sua e diga quais streamings ela tem.',
      action: 'Criar uma Casa',
    },
    /** None of her Casas has Serviços. */
    noServices: {
      title: 'Diga os serviços da Casa',
      body: 'Marque na Casa os streamings que vocês têm. Quando um filme das listas chegar a um deles, ele aparece aqui.',
      action: 'Ver suas Casas',
    },
    /** Nothing arrived yet. */
    nothing: {
      title: 'Nada chegou ainda',
      body: 'Ponha filmes na sua lista ou no Queremos ver da Casa. O filmes confere os serviços uma vez por dia e mostra aqui o que chegar.',
      action: 'Procurar filmes na Galeria',
    },
  },
  pages: {
    more: 'Mais filmes',
    loading: 'Carregando…',
    failed: 'Não deu para trazer mais filmes.',
    retry: 'Tentar de novo',
  },
  attribution: WATCH.attribution,
} as const
