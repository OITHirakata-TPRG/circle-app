// ダイス専用のローダー(docs/06-internals.md の17章)。BCDiceの `StaticLoader` は、1000以上のシステムをすべて読み込むので、
// 対応する9つだけを、静的にimportする(`systems.ts` の対応表と、そろえる)。
import 'bcdice/lib/bcdice/base'
import './translations'
import 'bcdice/lib/bcdice/game_system/DiceBot'
import 'bcdice/lib/bcdice/game_system/Cthulhu'
import 'bcdice/lib/bcdice/game_system/Cthulhu7th'
import 'bcdice/lib/bcdice/game_system/ShinobiGami'
import 'bcdice/lib/bcdice/game_system/DoubleCross'
import 'bcdice/lib/bcdice/game_system/Emoklore'
import 'bcdice/lib/bcdice/game_system/KyokoShinshoku'
import 'bcdice/lib/bcdice/game_system/SwordWorld'
import 'bcdice/lib/bcdice/game_system/SwordWorld2_0'
import 'bcdice/lib/bcdice/game_system/SwordWorld2_5'
import 'bcdice/lib/bcdice/game_system/NRR'
import Loader from 'bcdice/lib/loader/loader'
import type GameSystemClass from 'bcdice/lib/game_system'
import { systemOf } from './systems'

/** すべて静的に読み込み済みなので、動的な読み込みは、何もしない。 */
class DiceLoader extends Loader {
  async dynamicImportI18n(): Promise<Record<string, unknown>> {
    return {}
  }
  async dynamicImport(): Promise<void> {}
}

const loader = new DiceLoader()

/** IDから、システムのクラスを返す(対応外のIDは、通常ダイス)。 */
export async function loadSystem(id: string | null | undefined): Promise<GameSystemClass> {
  return loader.dynamicLoad(systemOf(id).system.id)
}
