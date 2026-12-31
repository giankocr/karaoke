export const ID = /^[\w-]{11}$/

/** Saca el id del video de un enlace, aunque venga con texto alrededor (como al compartir). */
export function videoIdFromText(text: unknown): string | null {
  if (typeof text !== 'string') return null
  for (const word of text.slice(0, 1000).split(/\s+/).filter(Boolean)) {
    let url: URL
    try {
      url = new URL(/^https?:\/\//i.test(word) ? word : `https://${word}`)
    } catch {
      continue
    }
    const host = url.hostname.replace(/^(www|m|music)\./, '')
    let id: string | null | undefined
    if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0]
    else if (host === 'youtube.com') {
      id = url.searchParams.get('v') ?? url.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)/)?.[1]
    }
    if (id && ID.test(id)) return id
  }
  return null
}
