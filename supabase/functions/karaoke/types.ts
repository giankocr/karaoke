export type Video = { id: string; title: string; channel: string; seconds: number | null }
export type Song = {
  id: number
  singer: string
  videoId: string
  title: string
  channel: string
  seconds: number | null
  mine: boolean
}
export type PartyState = {
  code: string
  name: string
  isHost: boolean
  current: Song | null
  queue: Song[]
}
