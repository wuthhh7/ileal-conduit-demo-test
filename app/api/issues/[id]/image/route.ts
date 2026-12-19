import { isDashboardAuthorized } from '@/lib/dashboard-auth';
import { issueImage } from '@/lib/issue-image';
import { getD1 } from '@/lib/server-db';

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  if (!(await isDashboardAuthorized(request)))
    return new Response(null, { status: 401 });
  const { id } = await context.params;
  if (!/^[1-9]\d{0,17}$/.test(id)) return new Response(null, { status: 400 });
  const row = await getD1()
    .prepare('select image_data from issues where id=?')
    .bind(id)
    .first<{ image_data: string | null }>();
  const image = issueImage(row?.image_data);
  if (!image) return new Response(null, { status: 404 });
  return new Response(new Uint8Array(image.bytes), {
    headers: {
      'Content-Type': image.type,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'same-origin',
    },
  });
}
