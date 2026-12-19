import type { Urgency } from './triage';

const menuHint = 'แตะ “เมนูบริการ” ด้านล่างของแชทเพื่อเลือกสิ่งที่ต้องการ';


export function welcomeLineMessage() {
  return [
    'ยินดีต้อนรับสู่ Ilieal Conduit Care 👋',
    'ระบบติดตามและดูแลผู้ป่วยผ่าน LINE',
    '',
    menuHint,
    '• วิดีโอให้ความรู้ — ดูคลิปการดูแลตนเอง',
    '• กรอกประวัติ — บันทึกข้อมูลก่อนเริ่มติดตาม',
    '• แจ้งอาการ — ส่งเรื่องให้พยาบาลตรวจสอบ',
    '',
    'เมื่อพยาบาลตอบกลับ คุณจะได้รับข้อความในแชทนี้',
  ].join('\n');
}

export function menuGuideLineMessage() {
  return [
    menuHint,
    '',
    'กรอกประวัติและแจ้งอาการได้จาก Rich Menu เท่านั้น',
    'หากไม่เห็นเมนู ให้แตะ “เมนูบริการ” ที่แถบด้านล่าง',
  ].join('\n');
}

export function profileConfirmationLineMessage() {
  return [
    '✅ บันทึกประวัติเรียบร้อย',
    '',
    'ข้อมูลของคุณถูกส่งให้ทีมพยาบาลแล้ว',
    'หากต้องการแจ้งอาการ ให้แตะ “แจ้งอาการ” ในเมนูบริการด้านล่าง',
  ].join('\n');
}

export function reportConfirmationLineMessage(id: string, urgency: Urgency) {
  const receipt = `รายการ #${id} ส่งเรื่องแล้ว\nสถานะ กำลังดำเนินการ`;
  return urgency === 'red'
    ? `${receipt}\nหากมีอาการรุนแรงหรือฉุกเฉิน ให้ไปห้องฉุกเฉินหรือโทร 1669 ทันที`
    : receipt;
}
export function symptomConfirmationLineMessage(
  urgency: Urgency,
  reply: string,
) {
  const urgencyText =
    urgency === 'red' ? 'เร่งด่วน' : urgency === 'yellow' ? 'เฝ้าระวัง' : 'ปกติ';
  return [
    '📩 รับข้อมูลแจ้งอาการแล้ว',
    '',
    `ระดับการติดตามเบื้องต้น: ${urgencyText}`,
    '',
    reply.trim(),
  ].join('\n');
}

export function nurseReplyLineMessage(
  id: string,
  subject: string,
  reply: string,
) {
  const cleanSubject = subject.replace(/\s+/g, ' ').trim();
  return [
    `รายการ #${id} · เสร็จสิ้น`,
    '',
    `เรื่อง: ${cleanSubject}`,
    '',
    'คำตอบจากพยาบาล',
    reply.trim(),
  ].join('\n');
}
