import type { InteractionContext } from '../../context'
import { componentsV2 } from '../../responses'
import type { InteractionResponse } from '../../types'

/** `/help`(3.6) */
export function runHelp(ctx: InteractionContext): InteractionResponse {
  return componentsV2([
    [
      '### 予定管理Bot',
      '・/table name … 卓を作ります(卓のスレッドの中で使うと、そのスレッドが通知先になります)',
      '・/add day hour [month] [minute] [table] … 卓のスレッドの中で、予定を確定します',
      '・/remove session … 予定を取り消します',
      '・/end-table [table] … 卓を終了にします',
      `詳しい操作や、予定の入力は、サイトで行えます: ${ctx.origin}`,
    ].join('\n'),
  ])
}
