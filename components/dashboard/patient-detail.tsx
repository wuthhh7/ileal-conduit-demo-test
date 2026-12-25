'use client';

import { SuspensionControl } from './suspension-control';
import Link from 'next/link';
import { ArrowLeft, CheckCircle2, Clock3, ContactRound, MessageSquareWarning } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { DashboardLogin } from './dashboard-login';
import { DashboardShell } from './dashboard-shell';
import { IssueAttachment } from './issue-attachment';
import type { PatientDetailData } from './types';
import { issueStatusLabel, thaiDate, urgencyLabel } from './types';
import { formatResponseMinutes } from '@/lib/issue-metrics';
import styles from './dashboard.module.css';

export function PatientDetail({ patientId }: { patientId: string }) {
  const [data, setData] = useState<PatientDetailData | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
    const response = await fetch(`/api/patients/${encodeURIComponent(patientId)}`, { cache: 'no-store' });
    if (response.status === 401) { setNeedsLogin(true); return false; }
    if (!response.ok) { setError(response.status === 404 ? 'ไม่พบข้อมูลผู้ป่วยรายนี้' : 'โหลดข้อมูลไม่สำเร็จ'); return false; }
    setData(await response.json());
    setNeedsLogin(false);
    setError('');
    return true;
    } catch { setError('โหลดประวัติไม่ได้ กรุณาลองใหม่'); return false; }
  }, [patientId]);

  useEffect(() => {
    const initial = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(initial);
  }, [load]);

  if (needsLogin) return <DashboardLogin onSuccess={load}/>;

  return <DashboardShell title={data?.patient.displayName || 'ประวัติผู้ป่วย'} description="ข้อมูลผู้ป่วยและประวัติการแจ้งปัญหา" onRefresh={load} headerProfile={data ? { name: data.patient.displayName, avatarUrl: data.patient.avatarUrl } : undefined}>
    <Link href="/dashboard/patients" className={styles.backLink}><ArrowLeft/>กลับไปรายชื่อผู้ป่วย</Link>
    {error && <div className={styles.error}>{error}</div>}
    {!data ? <div className={styles.loadingRows}><i/><i/><i/></div> : <>

      <section className={styles.patientInfoPanel} aria-labelledby="patient-profile-title">
        <header className={styles.panelTitle}>
          <div className={styles.patientAction}>
            <SuspensionControl compact patient={data.patient} reload={load} />
          </div>
          <span><ContactRound/></span><div><h2 id="patient-profile-title">ประวัติผู้ป่วยจาก LINE</h2><p>ข้อมูลที่ผู้ป่วยกรอกผ่านแบบฟอร์มประวัติ</p></div></header>
        <dl className={styles.patientInfoGrid}>
          <div><dt>ชื่อ–นามสกุล</dt><dd>{data.patient.displayName || 'ยังไม่ได้กรอก'}</dd></div>
          <div><dt>อายุ</dt><dd>{data.patient.age ? `${data.patient.age} ปี` : 'ยังไม่ได้กรอก'}</dd></div>
          <div><dt>เบอร์โทรศัพท์</dt><dd>{data.patient.phone || 'ยังไม่ได้กรอก'}</dd></div>
          <div><dt>การผ่าตัดหรือการรักษา</dt><dd>{data.patient.procedure || 'ยังไม่ได้กรอก'}</dd></div>
          <div><dt>วันที่กลับบ้าน</dt><dd>{thaiDate(data.patient.dischargeDate)}</dd></div>
        </dl>
      </section>
      <section className={styles.issueHistoryPanel}>
        <header className={styles.panelTitle}><span><MessageSquareWarning/></span><div><small>เรียงจากล่าสุด</small><h2>ประวัติการแจ้งปัญหา ({data.issues.length} ครั้ง)</h2></div></header>
        {data.issues.length ? <div className={styles.issueHistoryList}>{data.issues.map((issue) => <article key={issue.id} className={styles.issueHistoryItem}>
          <div className={styles.issueHistoryHeader}>
            <div>
              <strong>รายการ #{issue.id}</strong>
              <span className={`${styles.tableBadge} ${styles[issue.urgency]}`}>{urgencyLabel[issue.urgency]}</span>
              <small>{issue.category}</small>
            </div>
            <span className={`${styles.tableBadge} ${issue.status === 'answered' ? styles.green : styles.yellow}`}>
              {issueStatusLabel[issue.status]}
            </span>
          </div>
          <div className={styles.historyConversation}>
            <section>
              <div className={styles.historyMeta}><h4><MessageSquareWarning size={18}/>ผู้ป่วยแจ้ง</h4>
              <time>{thaiDate(issue.createdAt)}</time></div>
              <div className={`${styles.historyField} ${styles.historyFieldInline}`}><span>ชื่อเรื่อง :</span><h3>{issue.subject}</h3></div>
              {issue.detail?.trim() && issue.detail.trim() !== issue.subject.trim() && <div className={`${styles.historyField} ${styles.historyFieldInline}`}><span>รายละเอียด :</span><p>{issue.detail}</p></div>}
              {issue.onset && <small className={styles.issueHistoryOnset}><Clock3 size={16}/>เริ่มพบปัญหา {issue.onset}</small>}
              {issue.hasImage && <div className={styles.historyField}><span>รูปภาพประกอบ</span><IssueAttachment src={`/api/issues/${issue.id}/image`} alt="รูปประกอบจากผู้ป่วย"/></div>}
            </section>
            {issue.status === 'answered' ? (
              <section className={styles.issueHistoryReply}>
                <div className={styles.historyMeta}><h4><CheckCircle2 size={18}/>คำแนะนำจากพยาบาล</h4>
                <time>{thaiDate(issue.repliedAt)} · ใช้เวลาตอบ {formatResponseMinutes(issue.responseMinutes)}</time></div>
                <p>{issue.replyText || 'ไม่มีข้อความตอบกลับในประวัติ'}</p>
              </section>
            ) : (
              <section>
                <h4>รอคำตอบจากพยาบาล</h4>
                <Link href={`/dashboard/issues/unanswered#issue-${issue.id}`} className={styles.issueHistoryPending}>เปิดรายการเพื่อตอบกลับ →</Link>
              </section>
            )}
          </div>
        </article>)}</div> : <div className={styles.emptySmall}>ผู้ป่วยรายนี้ยังไม่เคยแจ้งปัญหา</div>}
      </section>
    </>}
  </DashboardShell>;
}
