import { ensureSuspensions, suspensionFields } from '@/lib/suspension';
import { isDashboardAuthorized } from '@/lib/dashboard-auth';
import {
  ensureIssueAttachmentColumn,
  ensureIssueUrgencyData,
  getD1,
} from '@/lib/server-db';
import { responseTimeMinutes } from '@/lib/issue-metrics';

export async function GET(request: Request) {
  if (!(await isDashboardAuthorized(request)))
    return Response.json({ error: 'unauthorized' }, { status: 401 });
  await Promise.all([
    ensureSuspensions(),
    ensureIssueAttachmentColumn(),
    ensureIssueUrgencyData(),
  ]);
  const issues = await getD1()
    .prepare(`select ${suspensionFields('p')}, i.id, i.patient_id as "patientId", p.display_name as "displayName", p.avatar_url as "avatarUrl",
    p.age as "patientAge", p.phone as "patientPhone", p.procedure as "patientProcedure", p.discharge_date as "patientDischargeDate",
    i.subject, i.category, i.detail, i.onset, i.urgency, i.status, i.reply_text as "replyText", (i.image_data is not null) as "hasImage", i.pending_reply as "pendingReply",
    i.created_at as "createdAt", i.replied_at as "repliedAt"
    from issues i join patients p on p.id = i.patient_id
    order by case when i.status = 'answered' then 2 else 1 end,
    case i.urgency when 'red' then 1 when 'yellow' then 2 else 3 end, i.created_at desc`)
    .all();
  return Response.json({
    issues: issues.results.map((issue) => ({
      ...issue,
      responseMinutes: responseTimeMinutes(
        String(issue.createdAt),
        typeof issue.repliedAt === 'string' ? issue.repliedAt : null,
      ),
    })),
  });
}
