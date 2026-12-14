// 対応するシステムの翻訳(日本語)を、BCDiceに読み込む。システムのクラスより先に読み込む必要があるので、
// `loader.ts` で、システムの読み込みより前に、import する。
// 対象を変えるときは、`systems.ts` の対応表と、ここを、そろえる(スーパークラスの翻訳も必要: SwordWorld2_5 < SwordWorld2_0 < SwordWorld)。

import { I18n } from 'bcdice/lib/internal'
import cthulhu from 'bcdice/lib/bcdice/i18n/Cthulhu.ja_jp.json'
import doubleCross from 'bcdice/lib/bcdice/i18n/DoubleCross.ja_jp.json'
import emoklore from 'bcdice/lib/bcdice/i18n/Emoklore.ja_jp.json'
import shinobiGami from 'bcdice/lib/bcdice/i18n/ShinobiGami.ja_jp.json'
import swordWorld from 'bcdice/lib/bcdice/i18n/SwordWorld.ja_jp.json'
import swordWorld20 from 'bcdice/lib/bcdice/i18n/SwordWorld2_0.ja_jp.json'
import swordWorld25 from 'bcdice/lib/bcdice/i18n/SwordWorld2_5.ja_jp.json'

for (const translation of [
  cthulhu,
  doubleCross,
  emoklore,
  shinobiGami,
  swordWorld,
  swordWorld20,
  swordWorld25,
]) {
  I18n.$load_translation(JSON.stringify(translation))
}
