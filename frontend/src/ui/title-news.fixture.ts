// The Notícias of a film the stories show (#3850): invented, since the Guardian's terms let nobody keep a real
// headline for a day.
import type { NewsHeadline } from '@filmes/finder/news-headlines'
import photo from './fixture-posters/tt9000101-backdrop.svg?url'

const article = (
  n: number,
  headline: string,
  byline: string | null,
  date: string,
  photo: string | null,
): NewsHeadline => ({
  headline,
  byline,
  date,
  url: `https://www.theguardian.com/film/2012/invented-${n}`,
  photo,
})

export const NEWS: readonly NewsHeadline[] = [
  article(
    1,
    '‘Nobody told us the lamp was real’: the cast of The Sand Lighthouse on nine weeks alone on an island, and the storm that rewrote the ending',
    'Ada Vale and Ben Ode',
    '2012-11-20',
    photo,
  ),
  article(
    2,
    'The Sand Lighthouse review – a slow burn',
    'Ada Vale',
    '2012-10-05',
    photo,
  ),
  article(
    3,
    'The Sand Lighthouse takes the top prize in Venice',
    null,
    '2012-09-08',
    null,
  ),
]
