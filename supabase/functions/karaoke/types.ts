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
/** Lo que quien organiza puede poner a mano; "playing" lo decide la pantalla. */
export type Status = 'queued' | 'done' | 'skipped' | 'removed'
export type PastSong = Song & { status: Status }
export type PartyState = {
  code: string
  name: string
  isHost: boolean
  current: Song | null
  queue: Song[]
  /** Ya cantadas o saltadas, la más reciente primero. Las quitadas solo las ve quien organiza. */
  history: PastSong[]
}
