// ダイスBotのコマンド(docs/05-bots.md の5章)。直接応答する(「処理中」は挟まない)。

import { findDiceSystemId, saveDiceSystemId } from '../../db/dice-settings'
import { stringOption, type InteractionContext } from '../context'
import { MSG } from '../messages'
import { publicComponentsV2, privateComponentsV2, ephemeral, publicQuiet } from '../responses'
import type { InteractionResponse } from '../types'
import { loadSystem } from './loader'
import { DICE_SYSTEMS, systemOf } from './systems'

const GUIDE_URL = 'https://docs.bcdice.org/'
const TEXT_LIMIT = 4000

/** Markdownの太字になるのを防ぐ。 */
const escapeAsterisks = (text: string) => text.replaceAll('*', '\\*')

function userIdOf(ctx: InteractionContext): string | null {
  return ctx.interaction.member?.user.id ?? null
}

/** `/dice`、`/d`(5.3) */
export async function runDice(ctx: InteractionContext): Promise<InteractionResponse> {
  const discordId = userIdOf(ctx)
  const roll = stringOption(ctx.interaction, 'roll')
  if (!discordId || !roll || roll.length > 100) return ephemeral(MSG.error)

  const stored = await findDiceSystemId(ctx.deps.db, discordId)
  const { system, known } = systemOf(stored)
  const GameSystem = await loadSystem(system.id)

  let result
  try {
    result = GameSystem.eval(roll)
  } catch {
    result = null
  }
  if (!result) return ephemeral(`入力に誤りがあります\n現在のダイス: \`${system.name}\``)

  const text = escapeAsterisks(roll)
  const outcome = escapeAsterisks(result.text)
  if (result.secret) return ephemeral(`>>> ${text}\n> ⇒ ${outcome}`)
  // 保存された設定が、対応外のシステムなら、通常ダイスで振り、本人にだけ知らせる(docs/06-internals.md の17.2)
  if (!known && stored !== null) {
    return ephemeral(
      `>>> ${text}\n⇒ ${outcome}\n(設定されたダイスが対応外なので、通常ダイスで振りました。/setdice で設定し直してください)`,
    )
  }
  return publicQuiet(`>>> ${text}\n⇒ ${outcome}`)
}

/** `/setdice`(5.4) */
export async function runSetDice(ctx: InteractionContext): Promise<InteractionResponse> {
  const discordId = userIdOf(ctx)
  const id = stringOption(ctx.interaction, 'system')
  const system = DICE_SYSTEMS.find((candidate) => candidate.id === id)
  if (!discordId || !system) return ephemeral(MSG.error)
  await saveDiceSystemId(ctx.deps.db, discordId, system.id, ctx.deps.now)
  return ephemeral(`使用するダイスを \`${system.name}\`に設定しました`)
}

/** 4000文字以内ごとに分ける(Text Displayの上限)。 */
function chunks(text: string): string[] {
  const parts: string[] = []
  for (let start = 0; start < text.length; start += TEXT_LIMIT) {
    parts.push(text.slice(start, start + TEXT_LIMIT))
  }
  return parts
}

/** `/info`(5.5): いま設定しているシステムの、コマンドの説明。 */
export async function runInfo(ctx: InteractionContext): Promise<InteractionResponse> {
  const discordId = userIdOf(ctx)
  if (!discordId) return ephemeral(MSG.error)
  const { system } = systemOf(await findDiceSystemId(ctx.deps.db, discordId))
  const GameSystem = await loadSystem(system.id)
  const help = String(GameSystem.HELP_MESSAGE)

  if (system.id === 'DiceBot') {
    // 共通ダイス: コマンドガイドの案内の行を除き、各行の先頭に `- ` を付ける
    const lines = help
      .split('\n')
      .filter(
        (line) =>
          line.trim() !== '' && !line.includes('コマンドガイド') && !line.includes(GUIDE_URL),
      )
      .map((line) => `- ${line}`)
    return privateComponentsV2([
      ...chunks(`### 共通ダイス\n>>> ${escapeAsterisks(lines.join('\n'))}`),
      `詳細は下記URLのコマンドガイドを参照\n${GUIDE_URL}`,
    ])
  }
  return privateComponentsV2([
    ...chunks(`### ${system.name} ダイス説明\n>>> ${escapeAsterisks(help)}`),
    `共通ダイスの詳細は下記URLのコマンドガイドを参照\n${GUIDE_URL}`,
  ])
}

/** `/help`(5.6) */
export function runDiceHelp(): InteractionResponse {
  return publicComponentsV2([
    [
      '### ダイスBot',
      '**BCDiceを利用したDiscord用のダイスボットです**',
      '・`/dice` (または `/d` ) : ダイスを振ります(例: 2d6)',
      '・`/setdice` : 自分の既定のシステムを設定します',
      '・`/info` : いまのシステムのコマンドの説明を表示します',
      `\n**対応するシステム** \n- \`${DICE_SYSTEMS.map((system) => system.name).join('`\n- `')}\``,
    ].join('\n'),
  ])
}
