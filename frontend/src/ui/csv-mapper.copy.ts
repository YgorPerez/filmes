// The words of "Outro CSV" (#645), the mapper on the imports page.
import type { CsvKindField, CsvColumn } from '#/content/csv-map'

const shortDate = (date: string) => {
  const [year, month, day] = date.split('-')
  return `${day}/${month}/${year}`
}

export const CSV_MAPPER = {
  title: 'Outro CSV',
  lead: 'Uma planilha, um site que o filmes não conhece ou um caderno passado a limpo. Diga qual coluna é o quê, veja a prévia e importe.',
  file: 'Arquivo CSV',
  wrongType: 'Esse arquivo não é um CSV.',
  picker: {
    pick: 'Escolher o CSV',
    none: 'Nenhum arquivo escolhido',
    change: 'Trocar o arquivo',
  },
  kind: 'O que o arquivo tem',
  kinds: {
    notas: 'Notas',
    vistos: 'Já vistos',
    lista: 'Watchlist',
  } satisfies Record<CsvKindField, string>,
  columns: {
    imdb: 'ID do IMDb (tt…)',
    title: 'Título',
    year: 'Ano',
    date: 'Data',
    rating: 'Nota',
  } satisfies Record<CsvColumn, string>,
  none: 'Nenhuma',
  filmColumns: 'Coluna do filme: o ID do IMDb (tt…) ou o título com o ano',
  dateHint: 'sem ela, vale o dia de hoje',
  scale: 'Escala da nota',
  scales: [
    { value: '10', label: '1 a 10' },
    { value: '5', label: '1 a 5' },
    { value: '100', label: '0 a 100' },
  ],
  needsFilm: 'Escolha a coluna do ID do IMDb ou a do título.',
  preview: 'Ver a prévia',
  previewing: 'Lendo…',
  previewTitle: (shown: number, total: number) =>
    shown === total
      ? `Prévia: ${total === 1 ? 'a linha' : `as ${total} linhas`}`
      : `Prévia: as primeiras ${shown} de ${total} linhas`,
  counts: (resolved: number, queued: number, outside: number) =>
    [
      `${resolved} ${resolved === 1 ? 'achado' : 'achados'} no Catálogo`,
      queued > 0 &&
        `${queued} ${queued === 1 ? 'vai' : 'vão'} para a fila, para você confirmar qual é`,
      outside > 0 &&
        `${outside} ${outside === 1 ? 'fica' : 'ficam'} de fora: o Catálogo do filmes não tem`,
    ]
      .filter(Boolean)
      .join('; ') + '.',
  head: {
    line: 'Linha',
    inFile: 'No arquivo',
    rating: 'Nota',
    date: 'Data',
    film: 'No Catálogo',
  },
  status: {
    queued: 'vai para a fila',
    outside: 'fora do Catálogo',
  },
  date: shortDate,
  submit: 'Importar',
  busy: 'Importando…',
  changed: 'O mapeamento mudou. Veja a prévia de novo antes de importar.',
}
