export type Video = { id: string; title: string; channel: string }
/** Resultado de búsqueda, con duración para elegir mejor. */
export type Found = Video & { seconds: number | null }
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
  loginRequired: boolean
  current: Song | null
  queue: Song[]
}
