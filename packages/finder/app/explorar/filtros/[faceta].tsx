import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

// One facet of the filters (#2770), over the facets.
export default function Facet() {
  const { faceta } = useLocalSearchParams<{ faceta: string }>()
  return <RoutePage path={`/explorar/filtros/${encodeURIComponent(faceta)}`} />
}
