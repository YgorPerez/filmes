/** What a stats page counts: her films, her Séries de TV, the anime among
 * both (#3193), or everything. An anime is a film or a Série too. Free of
 * Node: the app imports it from `@filmes/engine/stats-kind`. */
export type StatsKind = 'films' | 'shows' | 'anime' | 'all'
