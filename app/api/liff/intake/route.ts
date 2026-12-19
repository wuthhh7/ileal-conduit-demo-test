import { blockedMessage } from '@/lib/suspension';
import { readJsonObject } from '@/lib/request-body';
import { verifyLiffToken } from '@/lib/verify-liff-token';
import { issueImage } from '@/lib/issue-image';
import {
  classify,
  classifyReport,
  REPORT_CATEGORIES,
  type Urgency,
} from '@/lib/triage';
import {
  profileConfirmationLineMessage,
  reportConfirmationLineMessage,
  symptomConfirmationLineMessage,
} from '@/lib/line-messages';
import {
  ensureIssueAttachmentColumn,
  ensureIssueUrgencyData,
  getD1,
  getRuntimeConfig,
} from '@/lib/server-db';

type LineProfile = {
  userId?: string;
  displayName?: string;
  pictureUrl?: string;
};
type IntakeBody = {
  kind?: 'profile' | 'report' | 'symptom' | 'profile-status';
  accessToken?: string;
  data?: Record<string, unknown>;
};

async function stableId(value: string) {
  const hash = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return `line-${Array.from(new Uint8Array(hash))
    .slice(0, 8)
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')}`;
}

async function verifyLineUser(accessToken: string) {
  const response = await fetch('https://api.line.me/v2/profile', {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(6000),
  });
  if (!response.ok) return null;
  const profile = (await response.json()) as LineProfile;
  return profile.userId
    ? {
        userId: profile.userId,
        displayName: profile.displayName || 'ผู้ใช้ LINE',
        avatarUrl: profile.pictureUrl || null,
      }
    : null;
}

async function ensurePatient(
  userId: string,
  displayName: string,
  avatarUrl: string | null,
) {
  const db = getD1();
  const id = await stableId(userId);
  const now = new Date().toISOString();
  await db
    .prepare(`insert into patients (id, line_user_id, display_name, avatar_url, urgency, status, intake_json, created_at, updated_at)
    values (?, ?, ?, ?, 'green', 'awaiting_staff', '{}', ?, ?)
    on conflict(line_user_id) do update set avatar_url = coalesce(excluded.avatar_url, patients.avatar_url), updated_at = excluded.updated_at`)
    .bind(id, userId, displayName, avatarUrl, now, now)
    .run();
  return { id, now };
}

async function pushToChat(userId: string, text: string) {
  const token = getRuntimeConfig().lineToken;
  if (!token) return false;
  const response = await fetch('https://api.line.me/v2/bot/message/push', {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ to: userId, messages: [{ type: 'text', text }] }),
  });
  if (!response.ok) console.error('LINE push failed', response.status);
  return response.ok;
}

function text(data: Record<string, unknown>, field: string) {
  const value = data[field];
  return typeof value === 'string' || typeof value === 'number'
    ? String(value).trim()
    : '';
}

function imageData(data: Record<string, unknown>) {
  const value = data.imageData;
  if (value == null || value === '') return null;
  return typeof value === 'string' && issueImage(value) ? value : undefined;
}

export async function POST(request: Request) {
  const body = (await readJsonObject(request, 3_100_000)) as IntakeBody | null;
  const accessToken = body?.accessToken;
  if (
    !body ||
    typeof accessToken !== 'string' ||
    !/^[!-~]{1,2048}$/.test(accessToken) ||
    !body.kind ||
    !['profile', 'profile-status', 'report', 'symptom'].includes(body.kind) ||
    !body.data ||
    typeof body.data !== 'object' ||
    Array.isArray(body.data)
  )
    return Response.json(
      { error: 'ข้อมูลไม่ครบ กรุณาเปิดแบบฟอร์มจาก LINE อีกครั้ง' },
      { status: 400 },
    );
  let lineProfile;
  try {
    const valid = await verifyLiffToken(accessToken, body.kind === 'profile');
    lineProfile = valid ? await verifyLineUser(accessToken) : null;
  } catch {
    return Response.json(
      { error: 'เชื่อมต่อ LINE ไม่สำเร็จ กรุณาลองใหม่' },
      { status: 503 },
    );
  }
  if (!lineProfile)
    return Response.json(
      { error: 'ยืนยันบัญชี LINE ไม่สำเร็จ กรุณาปิดแล้วเปิดแบบฟอร์มใหม่' },
      { status: 401 },
    );

  if (body.kind !== 'profile-status') {
    const notice = await blockedMessage(lineProfile.userId);
    if (notice)
      return Response.json(
        { code: 'SUSPENDED', error: notice },
        { status: 403 },
      );
  }
  const db = getD1();
  if (
    body.kind === 'profile-status' ||
    body.kind === 'report' ||
    body.kind === 'symptom'
  ) {
    const profile = await db
      .prepare('select age from patients where line_user_id = ?')
      .bind(lineProfile.userId)
      .first<{ age: number | null }>();
    const profileComplete = typeof profile?.age === 'number' && profile.age > 0;

    if (body.kind === 'profile-status')
      return Response.json({ profileComplete });
    if (!profileComplete) {
      return Response.json(
        { code: 'PROFILE_REQUIRED', error: 'กรุณากรอกประวัติผู้ป่วยก่อนแจ้งปัญหา' },
        { status: 403 },
      );
    }
  }

  const savePatient = () =>
    ensurePatient(
      lineProfile.userId,
      lineProfile.displayName,
      lineProfile.avatarUrl,
    );

  if (body.kind === 'profile') {
    const name = text(body.data, 'name');
    const age = Number(text(body.data, 'age'));
    const phone = text(body.data, 'phone');
    const procedure = text(body.data, 'procedure').slice(0, 120);
    const dischargeDate = text(body.data, 'dischargeDate');
    const normalizedPhone = phone;
    if (
      !name ||
      name.length > 120 ||
      !Number.isInteger(age) ||
      age < 1 ||
      age > 120 ||
      !/^0\d{8,9}$/.test(normalizedPhone)
    ) {
      return Response.json(
        { error: 'ข้อมูลประวัติยังไม่ครบหรือไม่ถูกต้อง กรุณาตรวจทุกช่อง' },
        { status: 400 },
      );
    }
    if (dischargeDate) {
      const parsed = new Date(dischargeDate);
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(dischargeDate) ||
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== dischargeDate
      ) {
        return Response.json(
          { error: 'กรุณาตรวจสอบวันที่กลับบ้าน' },
          { status: 400 },
        );
      }
    }
    const summary = `ส่งแบบฟอร์มประวัติ\nชื่อ–นามสกุล: ${name}\nอายุ: ${age} ปี\nเบอร์โทรศัพท์: ${phone}`;
    const reply = profileConfirmationLineMessage();
    const patient = await savePatient();
    await db
      .prepare(
        `update patients set display_name = ?, age = ?, phone = ?, procedure = coalesce(?, procedure), discharge_date = coalesce(?, discharge_date), intake_field = null, updated_at = ? where id = ?`,
      )
      .bind(
        name.slice(0, 120),
        age,
        phone.slice(0, 10),
        procedure || null,
        dischargeDate || null,
        patient.now,
        patient.id,
      )
      .run();
    await db
      .prepare(
        `insert into messages (patient_id, role, body, created_at) values (?, 'user', ?, ?)`,
      )
      .bind(patient.id, summary, patient.now)
      .run();
    await db
      .prepare(
        `insert into messages (patient_id, role, body, reason, created_at) values (?, 'bot', ?, 'บันทึกจาก LIFF', ?)`,
      )
      .bind(patient.id, reply, patient.now)
      .run();
    if (!(await pushToChat(lineProfile.userId, reply).catch(() => false)))
      return Response.json({
        message: 'บันทึกประวัติแล้ว แต่ยังยืนยันการส่งข้อความเข้า LINE ไม่ได้ ไม่ต้องกรอกซ้ำ',
      });
    return Response.json({ message: 'ประวัติถูกบันทึกและส่งข้อความยืนยันเข้าแชทแล้ว' });
  }

  if (body.kind === 'report') {
    const subject = text(body.data, 'subject');
    const category = text(body.data, 'category');
    const detail = text(body.data, 'detail');
    const onset = text(body.data, 'onset');
    const attachment = imageData(body.data);
    if (
      !subject ||
      subject.length > 120 ||
      !REPORT_CATEGORIES.includes(
        category as (typeof REPORT_CATEGORIES)[number],
      ) ||
      !detail ||
      detail.length > 1500 ||
      !['ภายใน 1 ชั่วโมง', '1–6 ชั่วโมง', 'มากกว่า 6 ชั่วโมง', 'มากกว่า 1 วัน'].includes(
        onset,
      )
    )
      return Response.json(
        { error: 'ข้อมูลยังไม่ครบหรือประเภทปัญหาไม่ถูกต้อง กรุณาตรวจทุกช่อง' },
        { status: 400 },
      );
    if (attachment === undefined)
      return Response.json(
        { error: 'รูปประกอบไม่ถูกต้องหรือมีขนาดใหญ่เกินไป กรุณาเลือกรูปใหม่' },
        { status: 400 },
      );
    const patient = await savePatient();
    await Promise.all([
      ensureIssueAttachmentColumn(),
      ensureIssueUrgencyData(),
    ]);
    const urgency = classifyReport(category, onset, `${subject} ${detail}`);
    const summary = `แจ้งปัญหาผ่านแบบฟอร์ม\nหัวข้อ: ${subject}\nประเภท: ${category}\nเริ่มพบ: ${onset}\nรายละเอียด: ${detail}${attachment ? '\nรูปประกอบ: แนบแล้ว' : ''}`;
    const saved = await db
      .prepare(`insert into issues (patient_id, subject, category, detail, onset, urgency, status, image_data, created_at)
      values (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?) returning id`)
      .bind(
        patient.id,
        subject.slice(0, 120),
        category.slice(0, 80),
        detail.slice(0, 1500),
        onset.slice(0, 80),
        urgency,
        attachment,
        patient.now,
      )
      .first<{ id: string }>();
    if (!saved)
      return Response.json({ error: 'บันทึกรายการไม่สำเร็จ' }, { status: 500 });
    await db
      .prepare(`update patients set urgency = ?, updated_at = ? where id = ?`)
      .bind(urgency, patient.now, patient.id)
      .run();
    await db
      .prepare(
        `insert into messages (patient_id, role, body, reason, created_at) values (?, 'user', ?, 'แจ้งปัญหาจาก LIFF', ?)`,
      )
      .bind(patient.id, summary, patient.now)
      .run();
    const reply = reportConfirmationLineMessage(saved.id, urgency);
    await db
      .prepare(
        `insert into messages (patient_id, role, body, reason, created_at) values (?, 'bot', ?, 'ยืนยันรับเรื่อง', ?)`,
      )
      .bind(patient.id, reply, patient.now)
      .run();
    const notified = await pushToChat(lineProfile.userId, reply).catch(
      () => false,
    );
    return Response.json({
      message: notified
        ? reply
        : `${reply}\nส่งข้อความยืนยันเข้า LINE ไม่สำเร็จ กรุณาเก็บเลขรายการนี้ไว้`,
      urgency,
    });
  }

  const fields = [
    'symptom',
    'duration',
    'severity',
    'fever',
    'urination',
    'bleeding',
  ] as const;
  const values = Object.fromEntries(
    fields.map((field) => [field, text(body.data!, field)]),
  ) as Record<(typeof fields)[number], string>;
  const missing = fields.filter((field) => !values[field]);
  if (missing.length)
    return Response.json(
      { error: `ข้อมูลยังไม่ครบ กรุณากรอกเพิ่มอีก ${missing.length} ช่อง` },
      { status: 400 },
    );
  if (Object.values(values).some((value) => value.length > 1500))
    return Response.json({ error: 'ข้อความยาวเกินกำหนด' }, { status: 400 });
  const patient = await savePatient();
  let urgency: Urgency = classify(Object.values(values).join(' '));
  if (values.severity === 'รุนแรงมาก' || values.urination === 'ปัสสาวะไม่ออก')
    urgency = 'red';
  const summary = `แจ้งอาการผ่านแบบฟอร์ม\nอาการ: ${values.symptom}\nระยะเวลา: ${values.duration}\nความรุนแรง: ${values.severity}\nไข้: ${values.fever}\nการปัสสาวะ: ${values.urination}\nเลือดออก: ${values.bleeding}`;
  const reply =
    urgency === 'red'
      ? 'ระบบพบข้อมูลที่อาจเร่งด่วน กรุณาติดต่อพยาบาลหรือไปห้องฉุกเฉินทันที หากฉุกเฉินโทร 1669'
      : 'ระบบบันทึกอาการครบถ้วนแล้ว พยาบาลจะตรวจสอบข้อมูลและตอบกลับทางแชทนี้';
  const confirmation = symptomConfirmationLineMessage(urgency, reply);
  await db
    .prepare(
      `update patients set urgency = ?, status = 'awaiting_staff', intake_field = null, intake_json = ?, updated_at = ? where id = ?`,
    )
    .bind(urgency, JSON.stringify(values), patient.now, patient.id)
    .run();
  await db
    .prepare(
      `insert into messages (patient_id, role, body, created_at) values (?, 'user', ?, ?)`,
    )
    .bind(patient.id, summary, patient.now)
    .run();
  await db
    .prepare(
      `insert into messages (patient_id, role, body, reason, created_at) values (?, 'bot', ?, 'คัดกรองจาก LIFF', ?)`,
    )
    .bind(patient.id, confirmation, patient.now)
    .run();
  if (!(await pushToChat(lineProfile.userId, confirmation).catch(() => false)))
    return Response.json({
      message: confirmation + '\nยังยืนยันการส่งข้อความเข้า LINE ไม่ได้',
      urgency,
    });
  return Response.json({
    message: 'ข้อมูลอาการถูกบันทึกและส่งข้อความยืนยันเข้าแชทแล้ว',
    urgency,
  });
}
