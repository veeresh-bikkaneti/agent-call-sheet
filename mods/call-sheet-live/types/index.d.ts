export type DeckRows = string[]

declare module 'claude-code' {
  interface PluginState {
    'call-sheet-live': { rows: DeckRows }
  }
}
