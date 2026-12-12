// 利用資格の判定(docs/06-internals.md の10.1)。入出力だけの、純粋な関数。

export type EligibilityConfig = {
  adminRoleId: string
  /** ロールID → 階級(`RANK_ROLE_MAP`) */
  rankRoleMap: Record<string, number>
  /** ロールID → 期(`buildTermByRoleId` の結果) */
  termByRoleId: Record<string, number>
}

export type EligibilityWarning = 'multiple_ranks' | 'multiple_terms'

export type Eligibility = {
  eligible: boolean
  rankLevel: number | null
  term: number | null
  isAdmin: boolean
  warnings: EligibilityWarning[]
}

export type MemberRoles = { roles: string[]; isBot?: boolean }

/**
 * サーバーのメンバーが、利用資格を持つかを判定する。
 * 資格 = 階級ロールを持つ。管理者ロールを持つ人は、階級がなくても資格がある。
 * 期のロールは、資格に関係しない。
 */
export function judgeEligibility(member: MemberRoles, config: EligibilityConfig): Eligibility {
  if (member.isBot) {
    return { eligible: false, rankLevel: null, term: null, isAdmin: false, warnings: [] }
  }

  const ranks = member.roles.flatMap((id) => config.rankRoleMap[id] ?? [])
  const terms = member.roles.flatMap((id) => config.termByRoleId[id] ?? [])
  const isAdmin = member.roles.includes(config.adminRoleId)
  const warnings: EligibilityWarning[] = []
  if (ranks.length > 1) warnings.push('multiple_ranks')
  if (terms.length > 1) warnings.push('multiple_terms')

  const rankLevel = ranks.length > 0 ? Math.max(...ranks) : null
  const term = terms.length > 0 ? Math.max(...terms) : null
  return { eligible: rankLevel !== null || isAdmin, rankLevel, term, isAdmin, warnings }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * 期のロール名から、期の数字を読み取る。
 * 全角を半角にそろえ(NFKC)、前後の空白を除き、`^{接頭辞}(\d{1,3}){接尾辞}$` に完全一致するものだけを対象とする。
 */
export function parseTermRoleName(name: string, prefix: string, suffix: string): number | null {
  const normalize = (value: string) => value.normalize('NFKC').trim()
  const pattern = new RegExp(
    `^${escapeRegExp(normalize(prefix))}(\\d{1,3})${escapeRegExp(normalize(suffix))}$`,
  )
  const match = pattern.exec(normalize(name))
  if (!match) return null
  const term = Number(match[1])
  return term > 0 ? term : null
}

/** ロール一覧から、期のロール(ロールID → 期)を作る。`TERM_ROLE_MAP` があれば、そちらを優先する。 */
export function buildTermByRoleId(
  roles: { id: string; name: string }[],
  options: { prefix: string; suffix: string; termRoleMap?: Record<string, number> | undefined },
): Record<string, number> {
  const result: Record<string, number> = {}
  for (const role of roles) {
    const term = parseTermRoleName(role.name, options.prefix, options.suffix)
    if (term !== null) result[role.id] = term
  }
  return { ...result, ...options.termRoleMap }
}

/** 表示名は、ニックネーム > グローバル表示名 > ユーザー名 の順に採用する。 */
export function displayNameOf(member: {
  nick?: string | null
  user: { username: string; global_name?: string | null }
}): string {
  return member.nick || member.user.global_name || member.user.username
}
