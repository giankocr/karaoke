export type Video = { id: string; title: string; channel: string }
export type Song = {
  id: number
  singer: string
  videoId: string
  title: string
  channel: string
  mine: boolean
}
export type PartyState = {
  code: string
  name: string
  isHost: boolean
  current: Song | null
  queue: Song[]
}
