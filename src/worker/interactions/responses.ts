// Interactionの応答の組み立て(docs/05-bots.md の2.1)。

import {
  FLAG_COMPONENTS_V2,
  FLAG_EPHEMERAL,
  FLAG_SUPPRESS_NOTIFICATIONS,
  type InteractionResponse,
} from './types'

const MAX_LENGTH = 2000
const ACCENT = 0x336699

/** 2000文字を超えたら、切り詰める。 */
export function clip(text: string): string {
  return text.length <= MAX_LENGTH ? text : `${text.slice(0, MAX_LENGTH - 1)}…`
}

export const pong = (): InteractionResponse => ({ type: 1 })

/** 本人にだけ見える返信。メンションは飛ばさない。 */
export const ephemeral = (content: string): InteractionResponse => ({
  type: 4,
  data: { content: clip(content), flags: FLAG_EPHEMERAL, allowed_mentions: { parse: [] } },
})

/** 公開の返信(通知を抑える。ダイスの結果など)。 */
export const publicQuiet = (content: string): InteractionResponse => ({
  type: 4,
  data: {
    content: clip(content),
    flags: FLAG_SUPPRESS_NOTIFICATIONS,
    allowed_mentions: { parse: [] },
  },
})

/** 「処理中」(本人にだけ見える)。完了後に、`editOriginalResponse` で結果に置き換える。 */
export const deferred = (): InteractionResponse => ({ type: 5, data: { flags: FLAG_EPHEMERAL } })

/** 公開の「処理中」(通知を抑える)。完了後に、`editOriginalResponse` で結果に置き換える。 */
export const publicDeferred = (): InteractionResponse => ({
  type: 5,
  data: { flags: FLAG_SUPPRESS_NOTIFICATIONS, allowed_mentions: { parse: [] } },
})

export const autocompleteChoices = (
  choices: { name: string; value: string }[],
): InteractionResponse => ({ type: 8, data: { choices: choices.slice(0, 25) } })

/** `/help`: 公開の、Components V2(Container + Text Display)。 */
export const publicComponentsV2 = (texts: string[]): InteractionResponse => ({
  type: 4,
  data: {
    flags: FLAG_COMPONENTS_V2 | FLAG_SUPPRESS_NOTIFICATIONS,
    components: [
      {
        type: 17,
        accent_color: ACCENT,
        components: texts.map((content) => ({ type: 10, content })),
      },
    ],
  },
})

/** `/info`: 本人にだけ見える、Components V2(Container + Text Display)。 */
export const privateComponentsV2 = (texts: string[]): InteractionResponse => ({
  type: 4,
  data: {
    flags: FLAG_COMPONENTS_V2 | FLAG_EPHEMERAL,
    components: [
      {
        type: 17,
        accent_color: ACCENT,
        components: texts.map((content) => ({ type: 10, content })),
      },
    ],
  },
})
