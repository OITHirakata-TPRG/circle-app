import type { InteractionContext } from '../../context'
import { publicComponentsV2 } from '../../responses'
import type { InteractionResponse } from '../../types'

/** `/help`(3.6) */
export function runHelp(ctx: InteractionContext): InteractionResponse {
  return publicComponentsV2([
    [
      '### 予定管理Bot',
      '**予定管理用のBotです**',
      '・`/table`  : 卓を作ります(卓のフォーラムの中で使うと、そのフォーラムが通知先になります)',
      '・`/add`  : 卓のスレッドの中で、予定を確定します',
      '・`/remove` : 予定を取り消します',
      '・`/end-table` : 卓をWeb上で終了卓にします',
      `\n詳しい操作や、予定の入力は、サイトで行えます\n${ctx.origin}`,
    ].join('\n'),
  ])
}
