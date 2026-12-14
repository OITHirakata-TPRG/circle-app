import type { Deps } from '../services/deps'
import type { CommandOption, Interaction } from './types'

/** ハンドラに渡すもの。`deps.source` は、`discord` にしてある。 */
export type InteractionContext = {
  deps: Deps
  interaction: Interaction
  /** リクエストのURLのオリジン(サイトへのリンク用。docs/05-bots.md の2.4) */
  origin: string
}

export function optionOf(interaction: Interaction, name: string): CommandOption | undefined {
  return interaction.data?.options?.find((option) => option.name === name)
}

export function stringOption(interaction: Interaction, name: string): string | undefined {
  const value = optionOf(interaction, name)?.value
  return typeof value === 'string' && value !== '' ? value : undefined
}

export function numberOption(interaction: Interaction, name: string): number | undefined {
  const value = optionOf(interaction, name)?.value
  return typeof value === 'number' ? value : undefined
}
