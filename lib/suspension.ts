import { getD1, getRuntimeConfig } from './server-db';

let ready: Promise<unknown> | undefined;
// Keep the full history. One successor per event prevents duplicate actions from stale tabs.
export function ensureSuspensions() {
  return (ready ??= getD1()
    .prepare(`create table if not exists patient_suspensions (
 id serial primary key, patient_id text not null references patients(id),
 previous_id integer not null, blocked boolean not null, expires_at timestamptz,
 reason text not null, actor text not null, created_at timestamptz not null default now(),
 notified_at timestamptz, unique(patient_id,previous_id)
 )`)
    .run()
    .catch((error) => {
      ready = undefined;
      throw error;
    }));
}
const active = 's.blocked and (s.expires_at is null or s.expires_at > now())';
export function suspensionFields(alias: 'patients' | 'p') {
  return `(select json_build_object('version',s.id,'active',${active},'until',s.expires_at,'reason',s.reason)
 from patient_suspensions s where s.patient_id = ${alias}.id order by s.id desc limit 1) as suspension`;
}

export async function blockedMessage(lineId: string, webhook = false) {
  await ensureSuspensions();
  const db = getD1();
  const row = await db
    .prepare(`select s.id,${active} as active from patient_suspensions s
 join patients p on p.id=s.patient_id where p.line_user_id=? order by s.id desc limit 1`)
    .bind(lineId)
    .first<{ id: number; active: boolean }>();
  if (!row?.active) return null;
  if (webhook) {
    const claimed = await db
      .prepare(`update patient_suspensions set notified_at=now()
 where id=? and (notified_at is null or notified_at < now()-interval '5 minutes') returning id`)
      .bind(row.id)
      .first();
    if (!claimed) return '';
  }
  return `บัญชีนี้ถูกระงับการส่งข้อความ ข้อความนี้ไม่ได้ส่งถึงพยาบาล กรุณาติดต่อหน่วยพยาบาล ${getRuntimeConfig().nursePhone || ''}`.trim();
}

export async function changeSuspension(request: Request, id: string) {
  const input = await request.json().catch(() => null);
  const { version, hours, reason } = input ?? {};
  if (
    !Number.isSafeInteger(version) ||
    version < 0 ||
    ![0, 24, 168, null].includes(hours) ||
    typeof reason !== 'string' ||
    !reason.trim() ||
    reason.length > 300
  )
    return Response.json({ error: 'กรุณาตรวจสอบระยะเวลาและเหตุผล' }, { status: 400 });
  await ensureSuspensions();
  const result = await getD1()
    .prepare(`insert into patient_suspensions
 (patient_id,previous_id,blocked,expires_at,reason,actor)
 select p.id,coalesce(s.id,0),?,now()+cast(? as integer)*interval '1 hour',?,?
 from patients p left join lateral (select * from patient_suspensions where patient_id=p.id order by id desc limit 1) s on true
 where p.id=? and coalesce(s.id,0)=? and coalesce(${active},false)=?
 on conflict(patient_id,previous_id) do nothing returning id`)
    .bind(
      hours !== 0,
      hours || null,
      reason.trim(),
      getRuntimeConfig().dashboardUsername || 'dashboard',
      id,
      version,
      hours === 0,
    )
    .first();
  return result
    ? Response.json({ ok: true })
    : Response.json({ error: 'ข้อมูลเปลี่ยนแล้ว กรุณารีเฟรชหน้าก่อนลองอีกครั้ง' }, { status: 409 });
}
