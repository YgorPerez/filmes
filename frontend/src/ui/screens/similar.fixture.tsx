import type { FilmPage } from '@filmes/engine'
import { useQueryClient } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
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
