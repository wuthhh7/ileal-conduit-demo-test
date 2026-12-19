import { isDashboardAuthorized } from '@/lib/dashboard-auth';
import { getD1 } from '@/lib/server-db';

export async function GET(request: Request) {
  if (!(await isDashboardAuthorized(request)))
    return new Response(null, { status: 401 });
  const { results } = await getD1()
    .prepare(`
    select id::text as id, urgency, created_at as "createdAt"
    from issues where status <> 'answered' order by issues.id desc
  `)
    .all();
  return Response.json(
    { issues: results },
    { headers: { 'Cache-Control': 'private, no-store' } },
  );
}
