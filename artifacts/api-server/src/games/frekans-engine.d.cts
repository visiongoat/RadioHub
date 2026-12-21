type Card = { id: number; n?: number; c?: number; fx?: string }
type State = {
  round: number
  move: number
  winner: number
  turn: number
  bonus: number
  deck: Card[]
  used: Card[]
  hands: Card[][]
  lanes: Card[]
  history: { who: number; text: string }[]
  scores: number[]
  mixes: number[]
}
type MoveEvent = { who: number; move: number; gained?: Card[]; text: string }
declare const engine: {
  newGame(round: number, scores: number[], demo: boolean): State
  play(state: State, action: unknown): MoveEvent | undefined
  bot(state: State): unknown
}
export = engine
