// コマンドの登録簿(名前 → 処理)。docs/06-internals.md の9.1の4。

import type { InteractionContext } from './context'
import { runDice, runDiceHelp, runInfo, runSetDice } from './dice/handlers'
import { runAdd } from './main/handlers/add'
import { runEndTable } from './main/handlers/end-table'
import { runHelp } from './main/handlers/help'
import { runRemove } from './main/handlers/remove'
import { runTable } from './main/handlers/table'
import { ephemeral } from './responses'
import type { InteractionResponse } from './types'

export type CommandEntry =
  /** 時間がかかる処理: まず「処理中」を返し、完了後に、文面で置き換える */
  | { kind: 'deferred'; run: (ctx: InteractionContext) => Promise<string> }
  /** 直接応答する処理 */
  | {
      kind: 'direct'
      run: (ctx: InteractionContext) => InteractionResponse | Promise<InteractionResponse>
    }

export const DICE_REGISTRY: Record<string, CommandEntry> = {
  dice: { kind: 'direct', run: runDice },
  d: { kind: 'direct', run: runDice },
  setdice: { kind: 'direct', run: runSetDice },
  info: { kind: 'direct', run: runInfo },
  help: { kind: 'direct', run: runDiceHelp },
}

export const MAIN_REGISTRY: Record<string, CommandEntry> = {
  table: { kind: 'deferred', run: runTable },
  add: { kind: 'deferred', run: runAdd },
  remove: { kind: 'deferred', run: runRemove },
  'end-table': {
    kind: 'direct',
    run: async (ctx) => ephemeral(await runEndTable(ctx)),
  },
  help: { kind: 'direct', run: runHelp },
}
