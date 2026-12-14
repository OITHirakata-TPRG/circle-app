import { ScheduleEditor } from './myschedule/ScheduleEditor'

/** 自分の予定の入力(`/myschedule`)。 */
export function MySchedulePage() {
  return (
    <section className="space-y-4">
      <h1 className="text-xl font-bold">自分の予定</h1>
      <ScheduleEditor basePath="/api/me/schedule" />
    </section>
  )
}
