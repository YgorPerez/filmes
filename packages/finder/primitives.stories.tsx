import { useState } from 'react'
import { Text, View } from 'react-native'
import { label } from './access'
import { framed, phone, tv } from './story-rooms'
import { Avatar, AvatarFallback } from './ui/avatar'
import { Badge } from './ui/badge'
import { Checkbox } from './ui/checkbox'
import { Separator } from './ui/separator'
import { Skeleton } from './ui/skeleton'
import { Switch } from './ui/switch'
import { Tabs, TabsList, TabsTrigger } from './ui/tabs'
import { Text as Words } from './ui/text'
import { Toggle } from './ui/toggle'
import { ToggleGroup, ToggleGroupItem } from './ui/toggle-group'

// The phone's and the TV's React Native Reusables pieces (#2748), each in
// Sala de cinema: tabs, a one-of-few group, a toggle, a switch, a checkbox,
// a badge, an avatar, a rule and a skeleton. On the TV each control takes
// the D-pad's 3px ring.

export default { title: 'Screens/Primitives', decorators: [framed] }

function Pieces() {
  const [tab, setTab] = useState('feed')
  const [quality, setQuality] = useState('1080')
  const [swap, setSwap] = useState(true)
  const [cellular, setCellular] = useState(false)
  const [back, setBack] = useState(true)
  return (
    <View className="gap-3 p-4">
      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="feed">
            <Text className={label}>Seguindo</Text>
          </TabsTrigger>
          <TabsTrigger value="writeups">
            <Text className={label}>Resenhas</Text>
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <ToggleGroup
        type="single"
        value={quality}
        onValueChange={(value) => value && setQuality(value)}
      >
        {['720', '1080', '2160'].map((q) => (
          <ToggleGroupItem key={q} value={q}>
            <Words>{q}p</Words>
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Toggle size="chip" pressed={swap} onPressedChange={setSwap}>
        <Words>{swap ? '✓ Trocar' : 'Trocar'}</Words>
      </Toggle>
      <View className="flex-row items-center justify-between">
        <Text className={label}>Permitir dados móveis</Text>
        <Switch
          accessibilityLabel="Permitir dados móveis"
          checked={cellular}
          onCheckedChange={setCellular}
        />
      </View>
      <Checkbox checked={back} onCheckedChange={setBack}>
        <Text className={label}>Trazer de volta Amélie</Text>
      </Checkbox>
      <Separator />
      <View className="flex-row items-center gap-3">
        <Avatar alt="Ana" style={{ width: 48, height: 48 }}>
          <AvatarFallback>
            <Text className="text-title-m text-fg">A</Text>
          </AvatarFallback>
        </Avatar>
        <Badge variant="secondary">
          <Words>Infantil</Words>
        </Badge>
      </View>
      <View accessibilityLabel="Carregando" className="gap-2">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-5 w-full rounded-xs" />
      </View>
    </View>
  )
}

export const Phone = { ...phone, render: () => <Pieces /> }

export const TV = { ...tv, render: () => <Pieces /> }
