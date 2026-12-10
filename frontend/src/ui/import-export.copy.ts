// Levar daqui (#1421; the export side of each app's card before, #1301):
// what each app takes away, and where to put it in the other app.

const films = (n: number) => (n === 1 ? '1 filme' : `${n} filmes`)

export const IMPORT_EXPORT = {
  screen: {
    title: (name: string, own: boolean) =>
      own ? 'Levar daqui' : `Levar daqui: ${name}`,
    lead: (name: string, own: boolean) =>
      own
        ? 'Leve as suas Notas e o que você já viu para outro app.'
        : `Leve as Notas e os filmes vistos de ${name} para outro app.`,
    back: 'Importar',
  },
  /** The heading of each card's export part. */
  title: (app: string) => `Levar para o ${app}`,
  letterboxd: {
    lead: 'Um arquivo para cada coisa que o Letterboxd importa. Só o site do Letterboxd importa; o app não. Baixe aqui e envie em letterboxd.com, pelo navegador, com a sua conta.',
    diary: {
      name: 'Notas e Já vistos',
      what: 'vão para o diário, com a data em que viu e a Nota.',
      download: 'Baixar o CSV do diário',
      step: 'Em letterboxd.com/import, escolha o arquivo, confira os filmes e importe.',
      href: 'https://letterboxd.com/import/',
    },
    watchlist: {
      name: 'Watchlist',
      what: 'os filmes da sua lista que você ainda não viu.',
      download: 'Baixar o CSV da watchlist',
      step: 'No Letterboxd, abra a sua Watchlist, toque em “Import” e escolha o arquivo.',
    },
    list: {
      name: (title: string) => `Lista “${title}”`,
      what: (n: number) => `${films(n)}, na ordem e com as notas de cada um.`,
      download: (title: string) => `Baixar o CSV da Lista ${title}`,
      downloadShort: 'Baixar o CSV',
      step: 'Em letterboxd.com/list/new, toque em “Import”, escolha o CSV da Lista e salve.',
      href: 'https://letterboxd.com/list/new/',
    },
  },
  trakt: {
    lead: 'Manda ao seu Trakt as Notas e os Já vistos que ele ainda não tem, com a data em que viu quando o filmes sabe. Enviar de novo não repete nada.',
    submit: 'Enviar tudo ao Trakt',
    busy: 'Enviando ao Trakt',
    /** Not connected: only her own account takes a send. */
    connect: 'Para enviar ao Trakt, conecte a sua conta primeiro.',
    /** The way to connect, next to that line (#1363); its name tells it
     * from the import's own "Conectar o Trakt" higher in the card. */
    connectLink: 'Conectar o Trakt',
    connectLabel: 'Conectar o Trakt para enviar',
  },
  imdb: {
    app: 'Simkl e o MovieLens',
    lead: 'O Simkl e o MovieLens leem as Notas no formato do IMDb. O IMDb não importa arquivo.',
    download: 'Baixar o CSV das Notas (formato do IMDb)',
    steps: [
      'No Simkl, pelo navegador, abra “Apps”, depois “Import”, escolha o IMDb e envie o CSV.',
      'No MovieLens, abra “Import or Export Data” e envie o CSV como avaliações do IMDb.',
    ],
  },
} as const
