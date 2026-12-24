export type TableMessage = {
  id: string
  author: string
  name: string
  spectator: boolean
  premium?: boolean
  body: string
  reply: string | null
  sent: string
  pinned: boolean
}
export type ChatEvent =
  | { action: 'history'; messages: TableMessage[] }
  | { action: 'post'; message: TableMessage }
  | { action: 'pin'; id: string | null }
  | { action: 'remove'; ids: string[] }
  | { action: 'error'; error: string }
