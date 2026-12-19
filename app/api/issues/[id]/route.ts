import { isDashboardAuthorized } from '@/lib/dashboard-auth';
import { nurseReplyLineMessage } from '@/lib/line-messages';
import { pushLine } from '@/lib/line-push';
import { readJsonObject } from '@/lib/request-body';
import { getD1 } from '@/lib/server-db';

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isDashboardAuthorized(request)))
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  const { id } = await context.params;
  const body = await readJsonObject(request, 16384);
  const reply = typeof body?.reply === 'string' ? body.reply.trim() : '';
  if (!/^[1-9]\d{0,17}$/.test(id) || !reply || reply.length > 2000)
    return Response.json(
      { error: 'กรุณาตรวจเลขรายการและกรอกคำตอบไม่เกิน 2,000 ตัวอักษร' },
      { status: 400 },
    );

  const db = getD1();
  // The first writer reserves the text and key together. An ambiguous failure
  // can only replay the same payload, within LINE's 24-hour deduplication window.
  const issue = await db
    .prepare(`update issues i set
    reply_key = coalesce(i.reply_key, ?::uuid),
    reply_started_at = coalesce(i.reply_started_at, now()), pending_reply = ?, reply_attempt_at = now()
    from patients p where p.id = i.patient_id and i.id = ?
    and i.status in ('unanswered','in_progress') and
    (i.reply_key is null or (i.pending_reply = ? and i.reply_started_at > now() - interval '23 hours'
      and i.reply_attempt_at < now() - interval '15 seconds'))
    returning i.id, i.subject, i.reply_key as "key", p.line_user_id as "lineUserId"`)
    .bind(crypto.randomUUID(), reply, id, reply)
    .first<{ id: string; subject: string; key: string; lineUserId: string }>();
  if (!issue) {
    const existing = await db
      .prepare('select status from issues where id = ?')
      .bind(id)
      .first<{ status: string }>();
    if (!existing)
      return Response.json({ error: 'ไม่พบเรื่องนี้' }, { status: 404 });
    return Response.json(
      {
        error:
          existing.status === 'answered'
            ? 'เรื่องนี้ตอบกลับแล้ว'
            : 'มีคำตอบรอยืนยัน กรุณารีเฟรชและตรวจสอบการส่งก่อนตอบอีกครั้ง',
      },
      { status: 409 },
    );
  }
  const lineMessage = nurseReplyLineMessage(issue.id, issue.subject, reply);
  const delivery = await pushLine(issue.lineUserId, lineMessage, issue.key);
  if (delivery !== 'accepted') {
    if (delivery === 'rejected') {
      await db
        .prepare(`update issues set reply_key=null, reply_started_at=null, pending_reply=null, reply_attempt_at=null
        where id=? and reply_key=? and status <> 'answered' and reply_started_at=reply_attempt_at`)
        .bind(id, issue.key)
        .run();
    }
    return Response.json(
      {
        error:
          delivery === 'rejected'
            ? 'LINE ไม่รับข้อความ เรื่องนี้ยังเปิดอยู่'
            : 'ยังยืนยันการส่งไม่ได้ กรุณารอ 15 วินาทีแล้วส่งข้อความเดิมอีกครั้ง',
      },
      { status: 502 },
    );
  }
  const now = new Date().toISOString();
  await db
    .prepare(`with answered as (
      update issues set status='answered', reply_text=pending_reply, pending_reply=null, replied_at=?
      where id=? and reply_key=? and status in ('unanswered','in_progress') returning patient_id
    ) insert into messages (patient_id, role, body, reason, created_at)
      select patient_id, 'nurse', ?, 'ตอบกลับปัญหาจาก Dashboard', ? from answered`)
    .bind(now, id, issue.key, lineMessage, now)
    .run();
  return Response.json({ ok: true });
}
