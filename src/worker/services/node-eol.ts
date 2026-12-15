// Node.jsのサポート期限(EOL)の警告と停止(docs/06-internals.md の3.5、docs/01-functional.md の9.3)。
// 日付は、ビルドのときに埋め込まれる(`scripts/node-eol.ts`)。実行時には、ネットワークを使わない。

import { daysBetween, isValidDate, todayJst } from '../../shared/time'
import type { AdminAlert, NodeEolStatus, NodeEolLevel } from '../../shared/types'
import { insertAuditLog } from '../db/audit'
import { findEolNotice } from '../db/admin'
import generated from '../generated/node-eol.json'
import { newId } from '../lib/ids'
import { log } from '../lib/log'
import type { Deps } from './deps'

export type NodeEolData = { major: number | null; eolDate: string | null }

/** ビルドに埋め込まれた値 */
export const BUILT_NODE_EOL: NodeEolData = {
  major: generated.major,
  eolDate: generated.eolDate,
}

/** 管理用チャンネルに通知する、残り日数のしきい値(多い順) */
export const EOL_NOTICE_THRESHOLDS = [180, 90, 30, 7, 0] as const

/** 残り日数から、段階を決める。`daysLeft` が負なら、期限切れ(期限の当日は、まだ動く)。 */
export function levelOf(daysLeft: number | null): NodeEolLevel {
  if (daysLeft === null) return 'ok'
  if (daysLeft < 0) return 'expired'
  if (daysLeft <= 30) return 'critical'
  if (daysLeft <= 180) return 'warn'
  return 'ok'
}

export function evaluateNodeEol(data: NodeEolData, now: number, enforced: boolean): NodeEolStatus {
  const valid = data.eolDate !== null && isValidDate(data.eolDate)
  const daysLeft = valid ? daysBetween(todayJst(now), data.eolDate as string) : null
  return {
    major: data.major,
    eolDate: valid ? data.eolDate : null,
    daysLeft,
    level: levelOf(daysLeft),
    enforced,
  }
}

export function getNodeEolStatus(deps: Pick<Deps, 'now' | 'config'>): NodeEolStatus {
  return evaluateNodeEol(BUILT_NODE_EOL, deps.now, deps.config.nodeEolEnforce)
}

/** 期限の翌日から、サイトの機能を止めるか。日付が不明なら、止めない。 */
export function isStopped(status: NodeEolStatus): boolean {
  return status.enforced && status.level === 'expired'
}

/** 今回、通知するしきい値。残り日数が、しきい値以下になった、最も小さいもの(なければ null)。 */
export function noticeThreshold(daysLeft: number | null): number | null {
  if (daysLeft === null || daysLeft < 0) return null
  return [...EOL_NOTICE_THRESHOLDS].reverse().find((threshold) => daysLeft <= threshold) ?? null
}

function noticeText(status: NodeEolStatus, threshold: number): string {
  const head = `Node.js ${status.major} のサポートは ${status.eolDate} に終了します`
  if (threshold === 0) {
    return `【明日から、サイトが停止します】${head}(今日が期限です)。今日中に、Node.jsを更新して、デプロイしてください。`
  }
  const stop = status.enforced ? '期限の翌日から、サイトが停止します。' : ''
  return `【Node.jsのサポート期限が近づいています】${head}(あと${status.daysLeft}日)。更新してください。${stop}`
}

/**
 * 管理用チャンネルへの、期限の通知(毎日のCronから呼ぶ)。しきい値ごとに、1回だけ。
 * 送れなかったら、記録しない(翌日に、また試す)。例外は投げない。
 */
export async function notifyNodeEol(deps: Deps): Promise<'sent' | 'skipped'> {
  const status = getNodeEolStatus(deps)
  const threshold = noticeThreshold(status.daysLeft)
  const channelId = deps.config.adminChannelId
  if (threshold === null || status.major === null || !channelId) return 'skipped'
  try {
    if (await findEolNotice(deps.db, status.major, threshold)) return 'skipped'
    await deps.discord.postMessage(channelId, noticeText(status, threshold))
    await insertAuditLog(deps.db, {
      id: newId(),
      actorId: 'system',
      actorName: 'システム',
      action: 'node.eol.notice',
      targetType: 'system',
      targetId: 'node-eol',
      detail: JSON.stringify({ major: status.major, threshold, eolDate: status.eolDate }),
      byAdmin: false,
      source: 'cron',
      createdAt: deps.now,
    })
    return 'sent'
  } catch {
    log('node.eol.notice_failed', { threshold })
    return 'skipped'
  }
}

/** `/api/me` の `adminAlert`。警告がなければ(期限が遠い・日付が不明)、null。 */
export function adminAlertOf(status: NodeEolStatus): AdminAlert | null {
  if (status.level === 'ok' || status.eolDate === null || status.daysLeft === null) return null
  return {
    nodeEol: {
      level: status.level,
      major: status.major,
      eolDate: status.eolDate,
      daysLeft: status.daysLeft,
      enforced: status.enforced,
    },
  }
}
