'use client';
import { useRef, useState } from 'react';
import type { Patient } from './types';
import styles from './suspension.module.css';

export function SuspensionControl({
  patient,
  reload,
  compact = false,
}: {
  compact?: boolean;
  patient: Pick<Patient, 'id' | 'displayName' | 'suspension'>;
  reload: () => Promise<unknown>;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [other, setOther] = useState(false);
  const state = patient.suspension;
  const blocked = !!state?.active;
  const title = blocked ? 'ปลดระงับ' : 'ระงับการส่งข้อความ';
  const [version, setVersion] = useState(0);
  const details = blocked && (
    <div>
      <strong>
        ระงับอยู่ ·{' '}
        {state?.until
          ? 'ถึง ' +
            new Date(state.until).toLocaleString('th-TH', { timeZone: 'Asia/Bangkok' }) +
            ' น. (ไทย)'
          : 'จนกว่าจะปลด'}
      </strong>
      <p>{state?.reason}</p>
    </div>
  );
  return (
    <div className={compact ? styles.compact : styles.panel}>
      {!compact && details}
      <button
        type="button"
        className={styles.trigger}
        aria-label={`${title} · ${patient.displayName}`}
        aria-haspopup="dialog"
        data-restore={blocked}
        onClick={() => {
          setVersion(state?.version ?? 0);
          setError('');
          setOther(false);
          dialog.current?.querySelector('form')?.reset();
          dialog.current?.showModal();
        }}
      >
        {blocked ? 'ปลดระงับ' : 'ระงับ'}
      </button>
      <dialog
        ref={dialog}
        className={styles.dialog}
        aria-label={title}
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const form = new FormData(e.currentTarget);
            const reason = blocked || other ? form.get('note') : form.get('reason');
            const duration = form.get('duration');
            setBusy(true);
            setError('');
            try {
              const res = await fetch('/api/patients/' + encodeURIComponent(patient.id), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  version,
                  reason,
                  hours: blocked ? 0 : duration === 'manual' ? null : Number(duration),
                }),
              });
              if (!res.ok) {
                setError(
                  res.status === 401
                    ? 'กรุณาเข้าสู่ระบบใหม่'
                    : (await res.json().catch(() => null))?.error || 'บันทึกไม่สำเร็จ',
                );
                return;
              }
              dialog.current?.close();
              await reload();
            } catch {
              setError('ตรวจสอบการเชื่อมต่อ แล้วรีเฟรชเพื่อตรวจสอบสถานะ');
            } finally {
              setBusy(false);
            }
          }}
        >
          <h2>{title}</h2>
          {compact && details}
          <div>
            <b>{patient.displayName}</b>
            <br />
            <small>รหัสผู้ป่วย {patient.id}</small>
          </div>
          <p>
            {blocked
              ? 'บัญชีนี้จะส่งข้อความและแจ้งปัญหาได้อีกครั้ง'
              : 'ข้อความและการแจ้งปัญหาใหม่จะไม่ถึงพยาบาล ผู้ป่วยยังดูคลิปและเบอร์ติดต่อได้ คุณยังตอบรายการเดิมได้'}
          </p>
          {!blocked && (
            <>
              <label>
                ระยะเวลา
                <select name="duration">
                  <option value="24">24 ชั่วโมง</option>
                  <option value="168">7 วัน</option>
                  <option value="manual">จนกว่าจะปลด</option>
                </select>
              </label>
              <label>
                เหตุผลภายใน
                <select
                  required
                  name="reason"
                  defaultValue=""
                  onChange={(e) => setOther(e.target.value === 'other')}
                >
                  <option value="" disabled>
                    เลือกเหตุผล
                  </option>
                  <option>ส่งข้อความสแปม</option>
                  <option>ใช้ถ้อยคำไม่เหมาะสม</option>
                  <option>แจ้งปัญหาเท็จ</option>
                  <option value="other">อื่น ๆ</option>
                </select>
              </label>
            </>
          )}
          {(blocked || other) && (
            <label>
              ระบุเหตุผลภายใน
              <textarea required name="note" maxLength={300} />
            </label>
          )}
          {error && <p role="alert">{error}</p>}
          <footer>
            <button type="button" disabled={busy} onClick={() => dialog.current?.close()}>
              ยกเลิก
            </button>
            <button
              className={styles.action}
              data-restore={blocked}
              disabled={busy || version !== (state?.version ?? 0)}
            >
              {busy ? 'กำลังบันทึก…' : blocked ? 'ยืนยันปลดระงับ' : 'ยืนยันระงับ'}
            </button>
          </footer>
        </form>
      </dialog>
    </div>
  );
}
