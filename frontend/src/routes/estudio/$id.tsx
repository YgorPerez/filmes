import { createFileRoute } from '@tanstack/react-router'
import { facetPageRoute } from '#/ui/facet-page-route'

// The page of a studio (#3817), by its Wikidata id.
export const Route = createFileRoute('/estudio/$id')(facetPageRoute())
