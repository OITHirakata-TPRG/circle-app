// Interactionの処理の本体(docs/06-internals.md の9.1)。署名の検証は、入口(`routes/interactions.ts`)で済んでいる。

import { DiscordError } from '../discord/types'
import { AppError } from '../lib/errors'
import { log } from '../lib/log'
import type { Deps } from '../services/deps'
import type { InteractionContext } from './context'
import { MSG } from './messages'
import { runAutocomplete } from './main/handlers/autocomplete'
import { runRoleButton } from './roles/button'
import { DICE_REGISTRY, MAIN_REGISTRY } from './registry'
import { clip, deferred, publicDeferred, ephemeral, pong } from './responses'
import { BotMessage, InteractionType, type Interaction, type InteractionResponse } from './types'

export type BotName = 'main' | 'roles' | 'dice'

/** 利用者に見せる文言にする。詳細は、ログにだけ残す(トークンや、リクエストの本文は残さない)。 */
export function messageOf(error: unknown): string {
  if (error instanceof BotMessage) return error.message
  if (error instanceof DiscordError) return MSG.discord
  if (error instanceof AppError) {
    if (error.code === 'forbidden') return MSG.forbidden
    if (error.code === 'discord_error') return MSG.discord
  }
  log('error.unhandled', { name: error instanceof Error ? error.name : 'unknown' })
  return MSG.error
}

export async function handleInteraction(input: {
  deps: Deps
  bot: BotName
  interaction: Interaction
  origin: string
  /** 「処理中」を返したあとの処理を、続ける(`ctx.waitUntil`) */
  defer: (work: Promise<unknown>) => void
}): Promise<InteractionResponse> {
  const { interaction, bot, defer } = input
  const deps: Deps = { ...input.deps, source: 'discord' }

  if (interaction.type === InteractionType.Ping) return pong()
  if (interaction.guild_id !== deps.config.guildId) return ephemeral(MSG.wrongGuild)

  const ctx: InteractionContext = { deps, interaction, origin: input.origin }
  try {
    if (bot === 'main') return await handleMain(ctx, defer)
    if (bot === 'roles' && interaction.type === InteractionType.Component) {
      return await runRoleButton(ctx)
    }
    if (bot === 'dice' && interaction.type === InteractionType.Command) {
      const entry = DICE_REGISTRY[interaction.data?.name ?? '']
      if (entry?.kind === 'direct') return await entry.run(ctx)
    }
    return ephemeral(MSG.error)
  } catch (error) {
    return ephemeral(messageOf(error))
  }
}

async function handleMain(
  ctx: InteractionContext,
  defer: (work: Promise<unknown>) => void,
): Promise<InteractionResponse> {
  const { interaction, deps } = ctx
  if (interaction.type === InteractionType.Autocomplete) return runAutocomplete(ctx)
  if (interaction.type !== InteractionType.Command) return ephemeral(MSG.error)

  const entry = MAIN_REGISTRY[interaction.data?.name ?? '']
  if (!entry) return ephemeral(MSG.error)
  if (entry.kind === 'direct') return entry.run(ctx)

  // 3秒の制限: まず「処理中」を返し、結果で置き換える
  defer(
    (async () => {
      let text: string
      try {
        text = await entry.run(ctx)
      } catch (error) {
        text = messageOf(error)
      }
      try {
        await deps.discord.editOriginalResponse(
          interaction.application_id,
          interaction.token,
          clip(text),
        )
      } catch (error) {
        log('discord.error', {
          method: 'PATCH',
          reason: error instanceof DiscordError ? error.reason : 'unknown',
        })
      }
    })(),
  )
  if (entry.kind === 'publicDeferred') return publicDeferred()
  return deferred()
}
