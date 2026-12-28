import { appendFileSync } from 'node:fs'

// Observe the reader itself, including any calls made on the server during a page load.
if (process.env.E2E_FILM_CINEMAS === '1')
  Object.assign(globalThis, {
    async offlineCinemark() {
      appendFileSync(process.env.FILMES_DATABASE + '.seat-reads', 'read\n')
      return null
    },
  })

const film = (title: string, id: string | number, day = '2026-11-20') => ({
  titulo: title,
  emPreVenda: day === '2026-12-01',
  salas: [
    {
      nome: 'Sala 4',
      sessoes: [
        {
          id,
          sessaoAtiva: true,
          preco: 39.9,
          tipos: [
            ...(id === '108'
              ? []
              : [
                  {
                    nome: id === '109' ? 'Nacional' : 'Dublado',
                    apelido: 'DUB',
                  },
                ]),
            { nome: 'Normal', apelido: '2D' },
            { nome: 'D-Box', apelido: 'D-BOX' },
          ],
          horario: { dataHora: day + 'T13:10:00-03:00' },
          urlCompra:
            'https://checkout.ingresso.com/?sessionId=' +
            id +
            '&partnership=home',
        },
      ],
    },
  ],
})

function moocaListing(catalog: boolean) {
  return Response.json({
    Sucesso: true,
    httpcode: 200,
    response: JSON.stringify([
      {
        data: '2026-11-20',
        filmes: [
          film('Órbita de Vidro', '101'),
          film('Outro filme', '103'),
          ...(catalog
            ? [
                film('Mare Baixa', '112'),
                {
                  ...film('MARE BAIXA', '113'),
                  tituloOriginal: 'Another film',
                },
              ]
            : []),
          ...(process.env.E2E_CINEMARK === '1'
            ? [film('Um desencontro', '110')]
            : []),
        ],
      },
      {
        data: '2026-11-22',
        filmes: [
          film(
            catalog ? 'Cidade de Vidro' : 'Identificador inválido',
            105,
            '2026-11-22',
          ),
        ],
      },
      {
        data: '2026-11-23',
        filmes: [
          film('Navegantes', '106', '2026-11-23'),
          film('As Horas Lentas', '108', '2026-11-23'),
          film('Reprise', '109', '2026-11-23'),
        ],
      },
      {
        data: '2026-12-01',
        filmes: [
          ...(catalog
            ? [film("Curta + 'da' & Madrugáda?#", '111', '2026-12-01')]
            : []),
          film(
            catalog ? 'O Farol de Areia' : 'Contos de Inverno',
            '104',
            '2026-12-01',
          ),
        ],
      },
    ]),
  })
}

// Replay the two public mall listings in the built app without reaching a provider.
async function offlineCinemaListing(input: string) {
  const url = new URL(input)
  if (process.env.E2E_FILM_CINEMAS === 'offline')
    return new Response(null, { status: 503 })
  const catalog = process.env.E2E_FILM_CINEMAS === '1'
  if (catalog)
    appendFileSync(process.env.FILMES_DATABASE + '.listing-reads', 'read\n')
  if (url.hostname === 'moocaplaza.com.br') return moocaListing(catalog)
  if (
    url.hostname === 'www.internacionalshopping.com' &&
    url.searchParams.get('dia_pesquisa') === '21/11'
  )
    return new Response('')
  if (url.hostname === 'www.internacionalshopping.com')
    return new Response(`
    <div onclick="f_buscafilme('20/11', '1');"></div>
    <div onclick="f_buscafilme('21/11', '2');"></div>
    <div id="info-1"><img alt="${catalog ? 'Maré Baixa' : 'Órbita de Vidro'}">
      <div id="horarios-1"><b>Sala 2</b> - LEG -
       <a class='link-ingresso' href='https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000102' target='_blank'>17:20</a>
       ${process.env.E2E_CINEMARK === '1' ? "<a class='link-ingresso' href='https://www.cinemark.com.br/partner/00000000-0000-4000-8000-000000000103' target='_blank'>18:20</a>" : ''}
      </div>
    </div>`)
  throw new Error('Unexpected cinema listing')
}
Object.assign(globalThis, { offlineCinemaListing })
