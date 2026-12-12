// 同期の計画(docs/06-internals.md の10.6)。何も書き込まない、純粋な関数。

import { SECONDS_PER_DAY } from '../../shared/time'

/** 資格を失ってから、データを削除するまでの猶予(3日) */
export const GRACE_SECONDS = 3 * SECONDS_PER_DAY

export type EligibleMember = {
  discordId: string
  displayName: string
  avatar: string | null
  rankLevel: number | null
  term: number | null
  isAdmin: boolean
}

export type DbUser = EligibleMember & { id: string; leftAt: number | null }

export type SyncPlan = {
  /** DBにいない、資格のある人 */
  created: EligibleMember[]
  /** 在籍中で、表示名・アイコン・階級・期・管理者のどれかが変わった人 */
  updated: DbUser[]
  /** 在籍中で、資格を失った(またはメンバーでなくなった)人。`left_at` を設定する */
  left: DbUser[]
  /** `left_at` があり、資格が戻った人。`left_at` を空に戻し、項目も更新する */
  returned: DbUser[]
  /** `left_at` から猶予が過ぎた人(削除は、定期のCronだけが行う) */
  purgeable: DbUser[]
}

const FIELDS = ['displayName', 'avatar', 'rankLevel', 'term', 'isAdmin'] as const

function changed(user: DbUser, member: EligibleMember): boolean {
  return FIELDS.some((field) => user[field] !== member[field])
}

/**
 * @param users DBの `users` 全件
 * @param members Discordのメンバーのうち、資格のある人(Botは含めない)
 */
export function planSync(users: DbUser[], members: EligibleMember[], now: number): SyncPlan {
  const byDiscordId = new Map(members.map((member) => [member.discordId, member]))
  const known = new Set(users.map((user) => user.discordId))

  const plan: SyncPlan = {
    created: members.filter((member) => !known.has(member.discordId)),
    updated: [],
    left: [],
    returned: [],
    purgeable: [],
  }

  for (const user of users) {
    const member = byDiscordId.get(user.discordId)
    if (user.leftAt === null) {
      if (!member) plan.left.push(user)
      else if (changed(user, member)) plan.updated.push({ ...user, ...member })
    } else if (member) {
      plan.returned.push({ ...user, ...member, leftAt: null })
    } else if (user.leftAt <= now - GRACE_SECONDS) {
      plan.purgeable.push(user)
    }
  }
  return plan
}
