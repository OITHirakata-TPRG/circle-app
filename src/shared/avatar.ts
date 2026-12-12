// アイコンのURLは、サーバーで組み立てる(docs/06-internals.md の4.3)。

const CDN = 'https://cdn.discordapp.com'

export function avatarUrl(discordId: string, hash: string | null): string {
  if (hash) {
    const extension = hash.startsWith('a_') ? 'gif' : 'png'
    return `${CDN}/avatars/${discordId}/${hash}.${extension}`
  }
  // 既定のアイコン: (discord_id >> 22) % 6。桁あふれを避けるため BigInt で計算する
  const index = Number((BigInt(discordId) >> 22n) % 6n)
  return `${CDN}/embed/avatars/${index}.png`
}
