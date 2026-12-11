// "Traga o seu gosto" (#1512) and, for another Pessoa, "Traga o gosto de
// João" (#1538): every source the import reads.

import type { ImportSource } from '#/content/imports-search'

export const BRING_TASTE = {
  title: (name: string, self: boolean) =>
    self ? 'Traga o seu gosto' : `Traga o gosto de ${name}`,
  text: (name: string, self: boolean) =>
    self
      ? 'Traga as notas e os filmes que você já viu de outro site: cada um entra direto no seu gosto.'
      : `Traga as notas e os filmes que ${name} já viu de outro site: cada um entra direto no gosto de ${name}.`,
  sources: (self: boolean) =>
    ({
      letterboxd: { name: 'Letterboxd', hint: 'o perfil ou o ZIP do export' },
      trakt: { name: 'Trakt', hint: 'a conta, o perfil ou o ZIP' },
      imdb: {
        name: 'IMDb',
        hint: self ? 'o CSV das suas notas' : 'o CSV das notas',
      },
      netflix: { name: 'Netflix', hint: 'o histórico de um perfil' },
      tvtime: {
        name: 'TV Time',
        hint: self ? 'o backup que você guardou' : 'o backup guardado',
      },
      simkl: { name: 'Simkl', hint: 'o ZIP do export' },
      csv: { name: 'Outro CSV', hint: 'uma planilha de qualquer lugar' },
    }) satisfies Record<ImportSource, { name: string; hint: string }>,
  sourcesLabel: 'De onde trazer',
  /** On Avaliar, the folded line over the sources (#1596). */
  fold: 'Trazer de outro site',
  /** On the home, under the sources: the rating mode is the button below. */
  orRate: 'Não usa nenhum desses? Dê nota ao que você já viu.',
  /** On Avaliar, above the grid. */
  orRateBelow: (name: string, self: boolean) =>
    self
      ? 'Não usa nenhum desses? Dê nota abaixo ao que você já viu.'
      : `Não usa nenhum desses? Dê nota abaixo ao que ${name} já viu.`,
  /** Once she has a Nota or an import: one discreet line. */
  line: (name: string, self: boolean) =>
    self
      ? 'Usa outro site de filmes? Dá para trazer o seu histórico de lá.'
      : `${name} usa outro site de filmes? Dá para trazer o histórico de lá.`,
  lineLink: 'Importar',
} as const
