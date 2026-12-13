// 対応する9つのシステム(docs/05-bots.md の5.2、docs/06-internals.md の17.2)。
// 対応表(ID、クラス名、表示名)は、ここの1か所だけに置く。ほかの場所では、名前を直接書かない。

export type DiceSystem = {
  /** DBへの保存、`dynamicLoad`、Discordの選択肢の値に使う名前 */
  id: string
  /** ローダーの `systemImports` と、翻訳のキーに使う名前(Rubyのクラス名。`.` を使えない) */
  className: string
  /** 返信の文言に使う名前 */
  name: string
}

export const DEFAULT_SYSTEM_ID = 'DiceBot'

export const DICE_SYSTEMS: readonly DiceSystem[] = [
  { id: 'DiceBot', className: 'DiceBot', name: '通常ダイス' },
  { id: 'Cthulhu', className: 'Cthulhu', name: 'クトゥルフ神話TRPG' },
  { id: 'Cthulhu7th', className: 'Cthulhu7th', name: '新クトゥルフ神話TRPG' },
  { id: 'ShinobiGami', className: 'ShinobiGami', name: 'シノビガミ' },
  { id: 'DoubleCross', className: 'DoubleCross', name: 'ダブルクロス' },
  { id: 'Emoklore', className: 'Emoklore', name: 'エモクロアTRPG' },
  { id: 'KyokoShinshoku', className: 'KyokoShinshoku', name: '虚構侵蝕TRPG' },
  { id: 'SwordWorld2.5', className: 'SwordWorld2_5', name: 'ソード・ワールド2.5' },
  { id: 'NRR', className: 'NRR', name: 'nRR' },
]

/** IDから、システムを引く。対応外なら、通常ダイス(`known` は、対応外だったかどうか)。 */
export function systemOf(id: string | null | undefined): { system: DiceSystem; known: boolean } {
  const found = DICE_SYSTEMS.find((system) => system.id === id)
  if (found) return { system: found, known: true }
  return { system: DICE_SYSTEMS.find((system) => system.id === DEFAULT_SYSTEM_ID)!, known: false }
}
