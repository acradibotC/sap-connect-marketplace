/** One variable as the debugger showed it. */
export type Var = { name: string; type: string; value: string }

/** One place the debuggee stood: after LISTEN/ATTACH or a STEP. */
export type Frame = {
  at: string // ISO time
  kind: string // "stop", "stepOver", "stepInto", ...
  where: string // "PROGRAM/INCLUDE:LINE"
  what: string // "EVENT START-OF-SELECTION", "METHOD LOAD", ...
  stack: string[] // top first, as the tool printed it
  vars: Var[] // read while standing here
}

/** One debug session, from the catch to the detach. */
export type Recording = {
  id: string // debuggee id
  system: string
  user: string
  startedAt: string
  ended: boolean
  frames: Frame[]
}

export type Replay = {
  recordings: Recording[] // newest last
  sel: number // index into recordings
  frame: number // index into its frames
  playing: boolean
  confirmClear?: boolean // "Clear all" pressed once, waiting for the second press
  showAllVars?: boolean // every variable, not the first VARS_SHOWN
  fullStack?: boolean // the whole call stack, not the frames that changed
}

declare module 'claude-code' {
  interface PluginState {
    'sap-debug-replay': { replay: Shaped<Replay> }
  }
}
