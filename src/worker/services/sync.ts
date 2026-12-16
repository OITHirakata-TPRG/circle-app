// メンバー・ロールの同期(docs/06-internals.md の7章)。定期のCronと、管理者の手動実行で、同じ処理を使う。

import { oneMonthBefore, toJstDate, todayJst } from '../../shared/time'
import { findLastManualSyncAt, insertAuditLog } from '../db/audit'
import { purgeExpired } from '../db/purge'
import { listUsers, writeSync } from '../db/users'
import { DiscordError } from '../discord/types'
import { errors } from '../lib/errors'
import { newId } from '../lib/ids'
import { log } from '../lib/log'
import { notifyAdmins } from './admin-channel'
import type { Deps } from './deps'
import { buildTermByRoleId, displayNameOf, judgeEligibility } from './eligibility'
import { GRACE_SECONDS, planSync, type DbUser, type EligibleMember } from './sync-plan'

/** 資格を失う人が、これ以上いたら、管理用チャンネルに通知する */
export const LEFT_NOTICE_THRESHOLD = 5
/** 手動同期のクールダウン(秒) */
export const MANUAL_SYNC_COOLDOWN_SECONDS = 60
const MAX_NAMES_IN_LOG = 20

export type SyncResult = {
  dryRun: boolean
  counts: { created: number; updated: number; left: number; returned: number }
  created: string[]
  left: string[]
  returned: string[]
  /** 期のロールの表記が、1件も一致しなかったため、期の更新を飛ばした */
  termSkipped: boolean
}

export type SyncActor = { id: string; name: string }

type Fetched = {
  members: EligibleMember[]
  termPatternMatched: boolean
  /** サーバーのメンバー全員のID(資格の有無・Botかどうかを問わない) */
  memberDiscordIds: string[]
}

/** メンバー一覧とロール一覧を取得し(どちらかが失敗したら例外)、Botを除いて、利用資格を判定する。 */
async function fetchEligibleMembers(deps: Deps): Promise<Fetched> {
  const { discord, config } = deps
  const [rawMembers, roles] = await Promise.all([discord.listMembers(), discord.listRoles()])
  const termByRoleId = buildTermByRoleId(roles, {
    prefix: config.termPrefix,
    suffix: config.termSuffix,
    termRoleMap: config.termRoleMap,
  })

  const members: EligibleMember[] = []
  for (const raw of rawMembers) {
    const judged = judgeEligibility(
      { roles: raw.roles, isBot: raw.user.bot === true },
      { adminRoleId: config.adminRoleId, rankRoleMap: config.rankRoleMap, termByRoleId },
    )
    if (!judged.eligible) continue
    if (judged.warnings.length > 0) {
      log('sync.warn', { discordId: raw.user.id, warnings: judged.warnings.join(',') })
    }
    members.push({
      discordId: raw.user.id,
      displayName: displayNameOf(raw),
      avatar: raw.user.avatar ?? null,
      rankLevel: judged.rankLevel,
      term: judged.term,
      isAdmin: judged.isAdmin,
    })
  }
  return {
    members,
    termPatternMatched: Object.keys(termByRoleId).length > 0,
    memberDiscordIds: rawMembers.map((raw) => raw.user.id),
  }
}

async function recordAudit(
  deps: Deps,
  actor: SyncActor | null,
  detail: Record<string, unknown>,
): Promise<void> {
  await insertAuditLog(deps.db, {
    id: newId(),
    actorId: actor?.id ?? 'system',
    actorName: actor?.name ?? 'システム',
    action: 'members.sync',
    targetType: 'system',
    targetId: 'sync',
    detail: JSON.stringify(detail),
    byAdmin: actor !== null,
    source: actor ? 'web' : 'cron',
    createdAt: deps.now,
  })
}

/**
 * 同期。取得に失敗したら、何も変更せず、例外にする(管理用チャンネルに通知する)。
 * ドライランは、計画を返すだけで、何も書かない(操作ログも、通知もしない)。
 */
export async function syncMembers(
  deps: Deps,
  options: {
    dryRun: boolean
    actor: SyncActor | null
    /** メンバー一覧の取得に成功したときに、全員のIDを受け取る(Cronの削除で使う) */
    onMembers?: (memberDiscordIds: string[]) => void
  },
): Promise<SyncResult> {
  const { db, now } = deps
  const { dryRun, actor } = options
  const trigger = actor ? 'manual' : 'cron'

  let fetched: Fetched
  try {
    fetched = await fetchEligibleMembers(deps)
  } catch (error) {
    const reason = error instanceof DiscordError ? error.reason : 'unknown'
    log('sync.result', { trigger, ok: false, reason })
    if (!dryRun) {
      await recordAudit(deps, actor, { ok: false, error: reason }).catch(() => undefined)
      await notifyAdmins(
        deps,
        `【同期に失敗しました】Discordの取得でエラーが発生しました(${reason})。データは変更していません。`,
      )
    }
    throw errors.discord()
  }

  options.onMembers?.(fetched.memberDiscordIds)
  const users = await listUsers(db)

  // 期のロールの表記が、1件も一致しないのに、すでに期を持つ人がいるときは、期の更新を飛ばす
  // (表記を変えたのに、変数を直し忘れた場合に、全員の期が消える事故を防ぐ)
  const termSkipped = !fetched.termPatternMatched && users.some((user) => user.term !== null)
  const termByDiscordId = new Map(users.map((user) => [user.discordId, user.term]))
  const members = termSkipped
    ? fetched.members.map((member) => ({
        ...member,
        term: termByDiscordId.get(member.discordId) ?? null,
      }))
    : fetched.members

  const plan = planSync(users, members, now)
  const result: SyncResult = {
    dryRun,
    counts: {
      created: plan.created.length,
      updated: plan.updated.length,
      left: plan.left.length,
      returned: plan.returned.length,
    },
    created: plan.created.map((member) => member.displayName),
    left: plan.left.map((user) => user.displayName),
    returned: plan.returned.map((user) => user.displayName),
    termSkipped,
  }
  if (dryRun) return result

  try {
    await writeSync(db, {
      created: plan.created.map((member) => ({ ...member, id: newId(), identityId: newId() })),
      changed: [
        ...plan.updated.map((user) => ({ ...user, clearLeft: false })),
        ...plan.returned.map((user) => ({ ...user, clearLeft: true })),
      ],
      leftIds: plan.left.map((user: DbUser) => user.id),
      now,
    })
  } catch {
    log('sync.result', { trigger, ok: false, reason: 'db_error' })
    await recordAudit(deps, actor, { ok: false, error: 'db_error' }).catch(() => undefined)
    throw errors.server()
  }

  // 操作ログ: 件数。資格喪失が5人以上なら、その名前も残す
  const detail: Record<string, unknown> = { ok: true, counts: result.counts }
  if (plan.left.length >= LEFT_NOTICE_THRESHOLD)
    detail.left = result.left.slice(0, MAX_NAMES_IN_LOG)
  await recordAudit(deps, actor, detail).catch(() =>
    log('sync.result', { trigger, ok: false, reason: 'audit_failed' }),
  )
  log('sync.result', { trigger, ok: true, ...result.counts })

  if (plan.left.length >= LEFT_NOTICE_THRESHOLD) {
    const deleteDate = toJstDate(now + GRACE_SECONDS)
    await notifyAdmins(
      deps,
      `【資格を失った人がいます】${plan.left.length}人が資格を失いました。${deleteDate} 以降の同期で、データを削除します。\n` +
        result.left.map((name) => `・${name}`).join('\n'),
    )
  }
  if (termSkipped) {
    log('sync.warn', { reason: 'term_pattern_unmatched' })
    await notifyAdmins(
      deps,
      '【期のロールを読み取れません】期のロール名が、設定した表記(TERM_ROLE_PREFIX / TERM_ROLE_SUFFIX)に、1件も一致しません。期の更新を飛ばしました。',
    )
  }
  return result
}

/** 管理者の手動同期。ドライラン以外は、前回から1分以内なら、クールダウンにする。 */
export async function manualSync(
  deps: Deps,
  actor: SyncActor,
  dryRun: boolean,
): Promise<SyncResult> {
  if (!dryRun) {
    const last = await findLastManualSyncAt(deps.db)
    if (last !== null && deps.now - last < MANUAL_SYNC_COOLDOWN_SECONDS) {
      throw errors.cooldown(MANUAL_SYNC_COOLDOWN_SECONDS - (deps.now - last))
    }
  }
  return syncMembers(deps, { dryRun, actor })
}

/**
 * 毎日3:00(JST)のCron: 同期 + 削除。**削除は、同期が成功した回にだけ**行う。
 * 例外は投げず、結果を返す(Cronの入口は、薄く保つ)。
 */
export async function runDailySync(deps: Deps): Promise<{ synced: boolean; purged: boolean }> {
  let memberDiscordIds: string[] | undefined
  try {
    await syncMembers(deps, {
      dryRun: false,
      actor: null,
      onMembers: (ids) => (memberDiscordIds = ids),
    })
  } catch {
    return { synced: false, purged: false }
  }

  try {
    const counts = await purgeExpired(
      deps.db,
      deps.now,
      oneMonthBefore(todayJst(deps.now)),
      memberDiscordIds,
    )
    await insertAuditLog(deps.db, {
      id: newId(),
      actorId: 'system',
      actorName: 'システム',
      action: 'members.purge',
      targetType: 'system',
      targetId: 'purge',
      detail: JSON.stringify(counts),
      byAdmin: false,
      source: 'cron',
      createdAt: deps.now,
    })
    log('purge.result', { ok: true, ...counts })
    return { synced: true, purged: true }
  } catch {
    log('purge.result', { ok: false })
    return { synced: true, purged: false }
  }
}
