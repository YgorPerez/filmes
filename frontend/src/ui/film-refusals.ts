import type { FilmRefusal } from '#/content/person-action'

/** What a refused action on a film says. A file of its own: the posters need
 * it, and the film page's other words would come along to every grid. */
export const FILM_REFUSALS = {
  pedido: 'Faltou um campo, ou a nota não é de meia a 5 estrelas.',
  item: 'Esse Veto já não está no seu arquivo.',
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
  'visto-fora':
    'Este filme veio de um import ou de uma Sessão: o Já visto não sai por aqui.',
  expirou: 'Passaram os 10 segundos do Desfazer. Marque Vi de novo se quiser.',
} satisfies Record<FilmRefusal, string>
