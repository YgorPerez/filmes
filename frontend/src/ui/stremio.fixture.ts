import type { StremioPanel, StremioQuestions } from '#/platform/stremio'

/** Two films she opened in Stremio: yesterday and three days ago. */
export const STREMIO_QUESTIONS: StremioQuestions = {
  today: '2026-11-21',
  list: [
    {
      film: 'tt9000601',
      title: 'Pequenos Milagres',
      year: 2019,
      date: '2026-11-20',
    },
    {
      film: 'tt9000104',
      title: 'As Horas Lentas',
      year: 2021,
      date: '2026-11-18',
    },
  ],
}

export const STREMIO_CONNECTED: StremioPanel = {
  connected: true,
  since: '2026-11-02',
  editable: true,
  questions: STREMIO_QUESTIONS,
}

export const STREMIO_NEW: StremioPanel = {
  connected: false,
  since: null,
  editable: true,
  questions: { today: '2026-11-21', list: [] },
}
