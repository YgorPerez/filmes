import { createFileRoute } from '@tanstack/react-router'
import { facetPageRoute } from '#/ui/facet-page-route'

// The page of a country (#3817), by its Wikidata id.
export const Route = createFileRoute('/pais/$id')(facetPageRoute())
