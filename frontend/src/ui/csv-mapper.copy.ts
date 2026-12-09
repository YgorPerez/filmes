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
  /** The counters' list: they count every row, not only the preview's. */
  counts: (total: number) =>
    total === 1 ? 'Na linha do arquivo' : `Nas ${total} linhas do arquivo`,
  /** What each counter counts, by its number. */
  counters: {
    resolved: (n: number) =>
      n === 1 ? 'filme achado no Catálogo' : 'filmes achados no Catálogo',
    queued: (n: number) =>
      n === 1
        ? 'vai para a fila, para você confirmar qual é'
        : 'vão para a fila, para você confirmar qual é',
    outside: (n: number) =>
      n === 1
        ? 'fica de fora: o Catálogo do filmes não tem'
        : 'ficam de fora: o Catálogo do filmes não tem',
  },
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
