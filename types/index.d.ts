export type RunStatus = 'running' | 'done' | 'failed'

export type Run = {
  id: string
  agentId?: string
  type: string
  description: string
  model: string
  isBackground: boolean
  isWorkflow: boolean
  status: RunStatus
  startedAt: number
  endedAt?: number
  contextTokens: number
  contextMax: number
  tokens: number
  steps: number
  /** Rolled at spawn; absent on runs stored by an earlier version. */
  look?: Look
}

export type Look = {
  costume: string
  /** Accent: the costume's own color. */
  color: string
  /** Shell color of the crab. */
  body: string
}

export type Band = {
  /** Runs started at or after this time count toward the band's bar. */
  batchStart: number
  isHidden: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'bg-agents-ui': {
      runs: Run[]
      band: Band
      now: number
    }
  }
}
