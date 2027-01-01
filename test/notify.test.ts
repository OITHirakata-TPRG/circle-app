import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  cancelText,
  changeText,
  confirmText,
  gameCreatedText,
  gameEndedText,
  reminderText,
} from '../src/shared/notify-text'
import { addDays, startAtFrom, todayJst } from '../src/shared/time'
import { findUserById } from '../src/worker/db/users'
import { MOCK_MEMBERS, MOCK_THREADS } from '../src/worker/dev/fixtures'
import { DiscordError } from '../src/worker/discord/types'
import { AppError } from '../src/worker/lib/errors'
import { loginWithDiscordId } from '../src/worker/services/auth'
import type { Deps } from '../src/worker/services/deps'
import { assertNotifyChannel, listForumThreads } from '../src/worker/services/forum'
import {
  createGame,
  createGameWithNotice,
  patchGame,
  patchGameWithNotice,
} from '../src/worker/services/games'
import { resendNotify, runHourlyNotify } from '../src/worker/services/notify'
import { cancelSession, createSession, patchSession } from '../src/worker/services/sessions'
import type { DbUser } from '../src/worker/services/sync-plan'
import { ADMIN_CHANNEL_ID, makeDeps, NOW, resetDb, testDiscord } from './helpers'

beforeEach(resetDb)

const [ADMIN, GM, MEMBER] = MOCK_MEMBERS.map((member) => member.user.id) as [string, string, string]
const THREAD = MOCK_THREADS[0]!.id
const today = todayJst(NOW)
const day3 = addDays(today, 3)

async function userOf(discordId: string): Promise<DbUser> {
  const { userId } = await loginWithDiscordId(makeDeps(testDiscord().client), discordId, undefined)
  return (await findUserById(env.DB, userId))!
}

/** GMが、GMと一般さんの卓を作る(通知先は、引数で指定) */
async function setup(deps: Deps, notifyChannelId: string | null = THREAD) {
  const gm = await userOf(GM)
  const member = await userOf(MEMBER)
  const admin = await userOf(ADMIN)
  const { id } = await createGame(deps, gm, {
    name: '卓A',
    notifyChannelId,
    memberIds: [member.id],
  })
  return { gm, member, admin, gameId: id }
}

const input = (patch: Record<string, unknown> = {}) => ({
  date: day3,
  startTime: '21:00',
  ...patch,
})
const mentions = [`<@${GM}>`, `<@${MEMBER}>`]

describe('通知の文面', () => {
  const start = startAtFrom('2026-12-06', '21:00')!
  const later = startAtFrom('2026-12-07', '09:00')!
  it('確定・変更・取消。卓名とメンションを含む。URLがあれば、見出しがリンクになる', () => {
    const link = 'https://example.test/'
    const confirm = confirmText(['1', '2'], '卓A', start, link)
    expect(confirm).toContain(`[卓予定](<${link}>)を確定しました`)
    expect(confirm).toContain('卓A')
    expect(confirm).toContain('<@1>,<@2>')
    expect(changeText(['1'], '卓A', start, later, link)).toContain(
      `[卓予定](<${link}>)を変更しました`,
    )
    expect(cancelText([], '卓A', start, link)).toContain(`[卓予定](<${link}>)を取り消しました`)
    for (const text of [
      confirm,
      changeText(['1'], '卓A', start, later),
      cancelText([], '卓A', start),
    ]) {
      expect(text).not.toContain('youtube')
    }
    expect(confirmText([], '卓A', start)).toContain('📡通知: 卓予定を確定しました')
  })
  it('当日の通知は「本日」、前日の通知は「明日」', () => {
    expect(reminderText(['1'], '卓A', start, startAtFrom('2026-12-06', '11:00')!)).toBe(
      '### 予定通知 ー 卓A\n本日 12月6日(日) 21:00〜\n\n-# __見たらリアクション__👍\n-#<@1>',
    )
    expect(reminderText(['1'], '卓A', later, startAtFrom('2026-12-06', '23:00')!)).toBe(
      '### 予定通知 ー 卓A\n明日 12月7日(月) 09:00〜\n\n-# __見たらリアクション__👍\n-#<@1>',
    )
  })
})

describe('通知先の候補と検証', () => {
  it('対象のタグが付いた、ロックされていないスレッドだけ(アーカイブ済みも含む)。使っている卓も返す', async () => {
    const deps = makeDeps(testDiscord().client)
    const { gameId } = await setup(deps)
    const threads = await listForumThreads(deps)
    expect(threads.map((thread) => thread.name)).toEqual([
      'キャンペーンA',
      '終わった卓B(アーカイブ済み)',
    ])
    expect(threads[0]).toMatchObject({
      archived: false,
      linkedGames: [{ id: gameId, name: '卓A', status: 'active' }],
    })
    expect(threads[1]).toMatchObject({ archived: true, linkedGames: [] })
  })

  it('ロック済み・タグなし・別のチャンネル・存在しないスレッドは、通知先にできない', async () => {
    const deps = makeDeps(testDiscord().client)
    for (const id of [MOCK_THREADS[2]!.id, MOCK_THREADS[3]!.id, MOCK_THREADS[4]!.id, '1']) {
      await expect(assertNotifyChannel(deps, id)).rejects.toMatchObject({
        code: 'invalid_notify_channel',
      })
    }
    await expect(assertNotifyChannel(deps, THREAD)).resolves.toBeUndefined()
  })

  it('卓の作成・変更で、通知先を確認する(同じ値のままなら、確認しない)', async () => {
    const deps = makeDeps(testDiscord().client)
    const gm = await userOf(GM)
    await expect(
      createGame(deps, gm, { name: 'x', notifyChannelId: MOCK_THREADS[2]!.id }),
    ).rejects.toBeInstanceOf(AppError)
    const { gameId } = await setup(deps)
    await expect(
      patchGame(deps, gm, gameId, { notifyChannelId: MOCK_THREADS[3]!.id }),
    ).rejects.toMatchObject({ code: 'invalid_notify_channel' })
    // 同じ値なら、Discordに問い合わせない
    const failing = makeDeps(
      testDiscord({
        getThread: async () => {
          throw new DiscordError('discord_5xx')
        },
      }).client,
    )
    await expect(
      patchGame(failing, gm, gameId, { notifyChannelId: THREAD }),
    ).resolves.toBeUndefined()
  })
})

describe('卓の作成の通知(Web)', () => {
  it('文面: 通知先あり・なし。メンバーがいなければ「未設定」', () => {
    const base = { name: '卓A', gmDiscordId: '1', link: 'https://x.test/games/g' }
    expect(gameCreatedText({ ...base, channelId: '9', memberDiscordIds: ['2', '3'] })).toBe(
      '卓「卓A」を作成しました \n通知先: <#9>\nGM: <@1>\nメンバー: <@2>,<@3>\n[Webのリンク](https://x.test/games/g)',
    )
    expect(gameCreatedText({ ...base, channelId: null, memberDiscordIds: [] })).toBe(
      '卓「卓A」を作成しました \n通知先は未設定です。Webで設定してください。\nGM: <@1>\nメンバー: 未設定\n[Webのリンク](https://x.test/games/g)',
    )
  })

  it('通知先のスレッドへ、GMとメンバーへのメンションつきで投稿する', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const gm = await userOf(GM)
    const member = await userOf(MEMBER)
    const result = await createGameWithNotice(
      deps,
      gm,
      { name: '卓A', notifyChannelId: THREAD, memberIds: [member.id] },
      'https://example.test',
    )
    expect(result.notice).toBe('sent')
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ channelId: THREAD })
    expect(posts[0]!.content).toContain('卓「卓A」を作成しました')
    expect(posts[0]!.content).toContain(`GM: <@${GM}>`)
    expect(posts[0]!.content).toContain(`メンバー: <@${MEMBER}>`)
    expect(posts[0]!.content).toContain(`https://example.test/games/${result.id}`)
    expect([...posts[0]!.mentionUserIds!].sort()).toEqual([GM, MEMBER].sort())
  })

  it('notice: false・通知先なしは、skipped(投稿しない)。投稿に失敗しても、卓は作成される', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const gm = await userOf(GM)
    const origin = 'https://example.test'
    const off = await createGameWithNotice(
      deps,
      gm,
      { name: 'x', notifyChannelId: THREAD, notice: false },
      origin,
    )
    const none = await createGameWithNotice(deps, gm, { name: 'y' }, origin)
    expect([off.notice, none.notice]).toEqual(['skipped', 'skipped'])
    expect(posts).toHaveLength(0)

    const failing = makeDeps(
      testDiscord({
        postMessage: async () => {
          throw new DiscordError('discord_5xx')
        },
      }).client,
    )
    const failed = await createGameWithNotice(
      failing,
      gm,
      { name: 'z', notifyChannelId: THREAD },
      origin,
    )
    expect(failed.notice).toBe('failed')
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM games').first<{ n: number }>()
    expect(count?.n).toBe(3)
  })
})

describe('卓の終了の通知(Web)', () => {
  const origin = 'https://example.test'

  it('文面: Botの `/end-table` の返信と同じ文面に、リンクを付ける', () => {
    expect(gameEndedText({ name: '卓A', link: 'https://x.test/games/g' })).toBe(
      '卓「卓A」を終了卓にしました\n通知と予定の対象から外れます (Discordのタグの編集も忘れずに)\n[Webのリンク](https://x.test/games/g)',
    )
  })

  it('進行中→終了のときだけ、通知先のスレッドへ、GMとメンバーへのメンションつきで投稿する', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    const result = await patchGameWithNotice(deps, gm, gameId, { status: 'ended' }, origin)
    expect(result.notice).toBe('sent')
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ channelId: THREAD })
    expect(posts[0]!.content).toContain('卓「卓A」を終了卓にしました')
    expect(posts[0]!.content).toContain(`https://example.test/games/${gameId}`)
    expect([...posts[0]!.mentionUserIds!].sort()).toEqual([GM, MEMBER].sort())
  })

  it('進行中→終了以外の変更は notice: null。notice: false は skipped。すでに结束的な卓は再設定しても投稿しない', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    expect((await patchGameWithNotice(deps, gm, gameId, { name: '改名' }, origin)).notice).toBe(
      null,
    )
    // notice: false で終了にする(投稿しない)。進行中に戻して、再び終了 → ここで投稿
    expect(
      (await patchGameWithNotice(deps, gm, gameId, { status: 'ended', notice: false }, origin))
        .notice,
    ).toBe('skipped')
    expect((await patchGameWithNotice(deps, gm, gameId, { status: 'active' }, origin)).notice).toBe(
      null,
    )
    expect((await patchGameWithNotice(deps, gm, gameId, { status: 'ended' }, origin)).notice).toBe(
      'sent',
    )
    // すでに終了の卓の再設定と、終了→進行中は、進行中→終了の変更ではない
    expect((await patchGameWithNotice(deps, gm, gameId, { status: 'ended' }, origin)).notice).toBe(
      null,
    )
    expect((await patchGameWithNotice(deps, gm, gameId, { status: 'active' }, origin)).notice).toBe(
      null,
    )
    expect(posts).toHaveLength(1)
  })

  it('通知先が未設定・同じ変更で解除するなら skipped。通知先も一緒に変えたら、新しい通知先へ投稿する', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const unset = await setup(deps, null)
    expect(
      (await patchGameWithNotice(deps, unset.gm, unset.gameId, { status: 'ended' }, origin)).notice,
    ).toBe('skipped')
    const { gm, gameId } = await setup(deps)
    expect(
      (
        await patchGameWithNotice(
          deps,
          gm,
          gameId,
          { status: 'ended', notifyChannelId: null },
          origin,
        )
      ).notice,
    ).toBe('skipped')
    const moved = await setup(deps)
    const result = await patchGameWithNotice(
      deps,
      moved.gm,
      moved.gameId,
      { status: 'ended', notifyChannelId: MOCK_THREADS[1]!.id },
      origin,
    )
    expect(result.notice).toBe('sent')
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ channelId: MOCK_THREADS[1]!.id })
    expect(posts[0]!.content).toContain('卓「卓A」を終了卓にしました')
  })

  it('投稿に失敗しても、卓は終了になる(notice: failed)。再試行しない', async () => {
    let calls = 0
    const { client } = testDiscord({
      postMessage: async () => {
        calls += 1
        throw new DiscordError('discord_5xx')
      },
    })
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    const result = await patchGameWithNotice(deps, gm, gameId, { status: 'ended' }, origin)
    expect(result.notice).toBe('failed')
    expect(calls).toBe(1)
    const row = await env.DB.prepare('SELECT status, ended_at FROM games WHERE id = ?1')
      .bind(gameId)
      .first<{ status: string; ended_at: number | null }>()
    expect(row).toMatchObject({ status: 'ended', ended_at: NOW })
  })
})

describe('確定・変更・取消の通知', () => {
  it('確定: 通知先のスレッドへ、参加者へのメンションつきで送る', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    const result = await createSession(deps, gm, gameId, input())
    expect(result.notice).toBe('sent')
    expect(posts).toHaveLength(1)
    expect(posts[0]).toMatchObject({ channelId: THREAD })
    expect(posts[0]!.content).toContain('卓予定を確定しました')
    expect(posts[0]!.content).toContain('｜卓A')
    for (const mention of mentions) expect(posts[0]!.content).toContain(mention)
    expect([...posts[0]!.mentionUserIds!].sort()).toEqual([GM, MEMBER].sort())
  })

  it('限定の回は、選ばれた人だけにメンションする', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    await createSession(deps, gm, gameId, input({ audience: 'selected', memberIds: [] }))
    expect(posts[0]!.mentionUserIds).toEqual([GM])
  })

  it('通知しない設定・通知先が未設定のときは、skipped(送らない)', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    expect((await createSession(deps, gm, gameId, input({ notice: false }))).notice).toBe('skipped')
    const unset = await setup(deps, null)
    expect((await createSession(deps, unset.gm, unset.gameId, input())).notice).toBe('skipped')
    expect(posts).toEqual([])
  })

  it('送信に失敗しても、回は作られる(notice: failed)。再試行しない', async () => {
    let calls = 0
    const { client } = testDiscord({
      postMessage: async () => {
        calls += 1
        throw new DiscordError('discord_5xx')
      },
    })
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    const result = await createSession(deps, gm, gameId, input())
    expect(result.notice).toBe('failed')
    expect(calls).toBe(1)
    const count = await env.DB.prepare('SELECT COUNT(*) AS n FROM game_sessions').first<{
      n: number
    }>()
    expect(count?.n).toBe(1)
  })

  it('変更: 開始日時が変わったときだけ、旧→新の日時で送る', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    const { session } = await createSession(deps, gm, gameId, input())
    posts.length = 0

    // 通知時刻だけ・参加者だけの変更は、送らない
    expect((await patchSession(deps, gm, gameId, session.id, { notifyHour: 9 })).notice).toBe(
      'skipped',
    )
    expect(
      (await patchSession(deps, gm, gameId, session.id, { audience: 'selected', memberIds: [] }))
        .notice,
    ).toBe('skipped')
    expect(posts).toEqual([])

    const moved = await patchSession(deps, gm, gameId, session.id, { startTime: '20:00' })
    expect(moved.notice).toBe('sent')
    expect(posts[0]!.content).toContain('卓予定を変更しました')
    expect(posts[0]!.content).toContain('｜卓A')
    expect(posts[0]!.content).toContain(' → <t:') // 旧 → 新(Discordの時刻表記)
    expect(posts[0]!.mentionUserIds).toEqual([GM]) // 限定の回に変えたあと
  })

  it('取消: 削除の前に参加者を取得して送る。notice=false なら送らない', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    const first = await createSession(
      deps,
      gm,
      gameId,
      input({ audience: 'selected', memberIds: [] }),
    )
    const second = await createSession(deps, gm, gameId, input({ date: addDays(day3, 1) }))
    posts.length = 0

    expect((await cancelSession(deps, gm, gameId, first.session.id)).notice).toBe('sent')
    expect(posts[0]!.content).toContain('卓予定を取り消しました')
    expect(posts[0]!.content).toContain('｜卓A')
    expect(posts[0]!.mentionUserIds).toEqual([GM])
    expect((await cancelSession(deps, gm, gameId, second.session.id, false)).notice).toBe('skipped')
    expect(posts).toHaveLength(1)
  })
})

describe('当日(前日)の通知(毎時のCron)', () => {
  const sessionRow = (id: string) =>
    env.DB.prepare(
      'SELECT notify_at, notified_at, notify_attempts, notify_error FROM game_sessions WHERE id = ?1',
    )
      .bind(id)
      .first<{
        notify_at: number
        notified_at: number | null
        notify_attempts: number
        notify_error: string | null
      }>()

  async function dueSession(deps: Deps, date = day3) {
    const { gm, gameId } = await setup(deps)
    const { session } = await createSession(deps, gm, gameId, input({ date }))
    return { id: session.id, notifyAt: session.notifyAt!, startAt: session.startAt }
  }

  it('通知日時を過ぎた回に、メンションつきで送り、送信済みにする。2回目は送らない', async () => {
    const { client, posts } = testDiscord()
    const { id, notifyAt } = await dueSession(makeDeps(client))
    posts.length = 0

    // 通知日時の前は、送らない
    expect(await runHourlyNotify(makeDeps(client, { now: notifyAt - 1 }))).toEqual({
      sent: 0,
      failed: 0,
    })
    const now = notifyAt + 60
    expect(await runHourlyNotify(makeDeps(client, { now }))).toEqual({ sent: 1, failed: 0 })
    expect(posts).toHaveLength(1)
    expect(posts[0]!.content).toContain('### 予定通知 ー 卓A\n本日 ')
    expect(posts[0]!.content).toContain('21:00〜')
    expect(posts[0]!.mentionUserIds).toEqual(expect.arrayContaining([GM, MEMBER]))
    expect(await sessionRow(id)).toMatchObject({
      notified_at: now,
      notify_attempts: 1,
      notify_error: null,
    })
    expect(await runHourlyNotify(makeDeps(client, { now: now + 3600 }))).toEqual({
      sent: 0,
      failed: 0,
    })
    expect(posts).toHaveLength(1)
  })

  it('通知しない回(notifyHour: null)・開始を過ぎた回は、送らない', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, gameId } = await setup(deps)
    await createSession(deps, gm, gameId, input({ notifyHour: null }))
    const late = await createSession(deps, gm, gameId, input({ date: addDays(day3, 1) }))
    posts.length = 0
    expect(await runHourlyNotify(makeDeps(client, { now: late.session.startAt + 60 }))).toEqual({
      sent: 0,
      failed: 0,
    })
    expect(posts).toEqual([])
  })

  it('失敗すると、試行と理由を記録する。3回目の失敗で、管理用チャンネルに1回だけ知らせ、以後は対象外', async () => {
    const posts: { channelId: string; content: string }[] = []
    const { client } = testDiscord({
      postMessage: async (channelId, content) => {
        posts.push({ channelId, content })
        if (channelId === THREAD) throw new DiscordError('discord_5xx')
      },
    })
    const { id, notifyAt } = await dueSession(makeDeps(client))
    posts.length = 0

    for (let hour = 1; hour <= 3; hour++) {
      const result = await runHourlyNotify(makeDeps(client, { now: notifyAt + hour * 3600 }))
      expect(result).toEqual({ sent: 0, failed: 1 })
    }
    expect(await sessionRow(id)).toMatchObject({
      notified_at: null,
      notify_attempts: 3,
      notify_error: 'discord_5xx',
    })
    const toAdmin = posts.filter((post) => post.channelId === ADMIN_CHANNEL_ID)
    expect(toAdmin).toHaveLength(1)
    expect(toAdmin[0]!.content).toContain('卓A')

    // 4回目は、対象外(試しもしない)
    posts.length = 0
    expect(await runHourlyNotify(makeDeps(client, { now: notifyAt + 4 * 3600 }))).toEqual({
      sent: 0,
      failed: 0,
    })
    expect(posts).toEqual([])
  })

  it('429が返ったら、その回は打ち切る(残りは、次の毎時に回す)', async () => {
    let calls = 0
    const base = testDiscord()
    const deps = makeDeps(base.client)
    const { gm, gameId } = await setup(deps)
    const a = await createSession(deps, gm, gameId, input())
    // 同じ日の、別の卓の回(通知日時が同じ)
    const other = await setup(deps)
    await createSession(deps, other.gm, other.gameId, input())
    const { client } = testDiscord({
      postMessage: async () => {
        calls += 1
        throw new DiscordError('discord_429')
      },
    })
    const result = await runHourlyNotify(makeDeps(client, { now: a.session.notifyAt! + 60 }))
    expect(calls).toBe(1)
    expect(result.failed).toBe(1)
  })
})

describe('手動の再送', () => {
  it('管理者が、通知日時や試行回数を無視して送れる。送信済みになり、操作ログに残る', async () => {
    const { client, posts } = testDiscord()
    const deps = makeDeps(client)
    const { gm, admin, gameId } = await setup(deps)
    const { session } = await createSession(deps, gm, gameId, input())
    posts.length = 0
    await resendNotify(deps, admin, session.id)
    expect(posts).toHaveLength(1)
    const row = await env.DB.prepare('SELECT notified_at FROM game_sessions WHERE id = ?1')
      .bind(session.id)
      .first<{ notified_at: number | null }>()
    expect(row?.notified_at).toBe(NOW)
    const log = await env.DB.prepare(
      "SELECT by_admin FROM audit_logs WHERE action = 'session.notify.resend'",
    ).first<{ by_admin: number }>()
    expect(log?.by_admin).toBe(1)
  })

  it('管理者以外は forbidden。通知しない回は notice_disabled。存在しない回は not_found', async () => {
    const deps = makeDeps(testDiscord().client)
    const { gm, admin, gameId } = await setup(deps)
    const normal = await createSession(deps, gm, gameId, input())
    const off = await createSession(
      deps,
      gm,
      gameId,
      input({ date: addDays(day3, 1), notifyHour: null }),
    )
    await expect(resendNotify(deps, gm, normal.session.id)).rejects.toMatchObject({
      code: 'forbidden',
    })
    await expect(resendNotify(deps, admin, off.session.id)).rejects.toMatchObject({
      code: 'notice_disabled',
    })
    await expect(resendNotify(deps, admin, 'nope')).rejects.toMatchObject({ code: 'not_found' })
  })

  it('Discordで失敗したら、理由を記録して、エラーにする', async () => {
    const { client } = testDiscord()
    const deps = makeDeps(client)
    const { gm, admin, gameId } = await setup(deps)
    const { session } = await createSession(deps, gm, gameId, input())
    const failing = makeDeps(
      testDiscord({
        postMessage: async () => {
          throw new DiscordError('discord_403')
        },
      }).client,
    )
    await expect(resendNotify(failing, admin, session.id)).rejects.toBeInstanceOf(DiscordError)
    const row = await env.DB.prepare('SELECT notify_error FROM game_sessions WHERE id = ?1')
      .bind(session.id)
      .first<{ notify_error: string | null }>()
    expect(row?.notify_error).toBe('discord_403')
  })
})
