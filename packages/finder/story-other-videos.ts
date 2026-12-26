// The videos of a story's title besides its trailer (#3838).
import type { OtherVideo } from './other-videos'

const video = (
  n: number,
  name: string,
  type: OtherVideo['type'],
  language: OtherVideo['language'] = 'en',
): OtherVideo => ({
  link: `https://www.youtube.com/watch?v=storyVideo${n}`,
  name,
  type,
  language,
})

export const MANY_VIDEOS: readonly OtherVideo[] = [
  video(1, 'O Farol de Areia | Teaser', 'teaser', 'pt'),
  video(2, 'Marina Duarte apresenta a ilha', 'featurette', 'pt'),
  video(3, 'The Sand Lighthouse | Official Trailer 2', 'trailer'),
  video(4, 'The Sand Lighthouse | “The storm arrives”', 'clip'),
  video(
    5,
    'The Sand Lighthouse | How the crew built a lighthouse that sinks, from the first drawing to the last day of the shoot',
    'behindTheScenes',
  ),
  video(6, 'The Sand Lighthouse | Bloopers', 'bloopers'),
]
