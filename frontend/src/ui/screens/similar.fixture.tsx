import type { FilmPage } from '@filmes/engine'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { MANY_VIDEOS } from '../../../../packages/finder/story-other-videos'
import { MANY_RELEASES } from '../../../../packages/finder/story-releases'
import { releasesQuery } from '../film-releases-query'
import { otherVideosQuery } from '../other-videos-query'
import { similarQuery } from '../similar-titles'
import { SAMPLE_CARDS } from './title-samples.fixture'

/** A decorator: the Parecidos of `page` are read already (#2978). */
export const withSimilar = ({ id, viewer }: FilmPage) =>
  function Similar(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(
        similarQuery(id, viewer?.person).queryKey,
        SAMPLE_CARDS.filter((card) => card.id !== id),
      ),
    )
    return <Story />
  }

/** A decorator: the videos of `film` besides the trailer are read already
 * (#3838). */
export const withVideos = (film: string) =>
  function Videos(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(otherVideosQuery(film).queryKey, [...MANY_VIDEOS]),
    )
    return <Story />
  }

/** A decorator: the dates of `film` in other countries are read already
 * (#3812). */
export const withReleases = (film: string) =>
  function Releases(Story: () => ReactNode) {
    const client = useQueryClient()
    useState(() =>
      client.setQueryData(releasesQuery(film).queryKey, [...MANY_RELEASES]),
    )
    return <Story />
  }
