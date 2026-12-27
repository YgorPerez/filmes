import { useLocalSearchParams } from 'expo-router'
import { RoutePage } from '../../../route-page'

export default function Language() {
  const { id } = useLocalSearchParams<{ id: string }>()
  return <RoutePage path={`/idioma/${id}`} />
}
