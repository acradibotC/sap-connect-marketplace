/** One test method of a run, as far as the answer names it. */
export type Method = {
  cls: string // local test class, upper case
  name: string // test method, upper case
  failed: boolean
  title?: string // the alert's title
  at?: string // where it was raised
  seconds?: number
}

/** One ABAP Unit run of a class. */
export type Run = {
  id: string
  object: string // "ZCL_X"
  system: string
  at: string // ISO time
  ok: boolean
  counts: { classes: number; methods: number; passed: number; failed: number; notRun: number }
  failuresOnly: boolean // the answer lists failed methods only
  methods: Method[]
  note?: string // why nothing ran, or which classes did not
}

/** One planned test case, from the project's list for the class. */
export type Case = {
  no: string
  method?: string // method under test
  case: string
  given?: string
  expected?: string
  from?: string // place in the design, or line of code
  test?: string // "LTCL_X=>METHOD", when a test was written for it
}

export type Plan = { file: string; cases: Case[]; problem?: string }

export type Board = {
  runs: Run[] // newest last
  sel: number
  plans: Record<string, Plan> // by object name
  known: Record<string, string[]> // by object name: "CLS=>METHOD" seen in a full run
  confirmClear?: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'sap-unit-test-panel': { board: Shaped<Board> }
  }
}
