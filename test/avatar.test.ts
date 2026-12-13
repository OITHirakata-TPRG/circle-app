import { describe, expect, it } from 'vitest'
import { avatarUrl } from '../src/shared/avatar'

describe('avatarUrl', () => {
  it('ハッシュがあれば、アイコンのURL(アニメーションは gif)', () => {
    expect(avatarUrl('123', 'abc')).toBe('https://cdn.discordapp.com/avatars/123/abc.png')
    expect(avatarUrl('123', 'a_abc')).toBe('https://cdn.discordapp.com/avatars/123/a_abc.gif')
  })

  it('ハッシュがなければ、既定のアイコン(BigIntで計算)', () => {
    // (2^22 * 7 + 5) >> 22 = 7、7 % 6 = 1
    expect(avatarUrl(String(2 ** 22 * 7 + 5), null)).toBe(
      'https://cdn.discordapp.com/embed/avatars/1.png',
    )
    // Number では精度が落ちる大きさのID
    expect(avatarUrl('987654321098765432', null)).toMatch(/embed\/avatars\/[0-5]\.png$/)
  })
})
