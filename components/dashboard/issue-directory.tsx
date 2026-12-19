'use client';

import { SuspensionControl } from './suspension-control';
import Link from 'next/link';
import {
  CheckCircle2,
  Clock3,
  MessageCircleReply,
  Search,
  Send,
} from 'lucide-react';
import {
  Fragment,
  type SyntheticEvent,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { DashboardLogin } from './dashboard-login';
import { DashboardShell } from './dashboard-shell';
import { useDashboardNotifications } from './dashboard-notifications';
import { IssueAttachment } from './issue-attachment';
import { PatientAvatar } from './patient-avatar';
import type { Issue } from './types';
import { issueStatusLabel, thaiDate, urgencyLabel } from './types';
import { formatResponseMinutes } from '@/lib/issue-metrics';
import { REPORT_CATEGORIES } from '@/lib/triage';
import styles from './dashboard.module.css';

export function IssueDirectory({ view }: { view: 'unanswered' | 'answered' }) {
  const [issues, setIssues] = useState<Issue[]>([]);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [urgencyFilter, setUrgencyFilter] = useState<'all' | Issue['urgency']>(
    'all',
  );
  const [activeIssue, setActiveIssue] = useState<string | null>(null);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const { notify, sync } = useDashboardNotifications();

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/issues', { cache: 'no-store' });
      if (response.status === 401) {
        setNeedsLogin(true);
        setLoading(false);
        return false;
      }
      if (!response.ok) throw new Error('load failed');
      const body = (await response.json()) as { issues: Issue[] };
      setIssues(body.issues || []);
      setNeedsLogin(false);
      setError('');
      return true;
    } catch {
      setError('โหลดรายการปัญหาไม่สำเร็จ กรุณาลองใหม่');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initial = window.setTimeout(() => {
      void load();
    }, 0);
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refresh, 60_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('dashboard:queue-change', refresh);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('dashboard:queue-change', refresh);
    };
  }, [load]);

  const visibleIssues = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase('th');
    return issues.filter(
      (issue) =>
        (view === 'answered'
          ? issue.status === 'answered'
          : issue.status !== 'answered') &&
        (categoryFilter === 'all' || issue.category === categoryFilter) &&
        (urgencyFilter === 'all' || issue.urgency === urgencyFilter) &&
        (!normalized ||
          [
            `#${issue.id}`,
            issue.displayName,
            issue.subject,
            issue.category,
            issue.detail,
          ]
            .join(' ')
            .toLocaleLowerCase('th')
            .includes(normalized)),
    );
  }, [categoryFilter, issues, query, urgencyFilter, view]);

  useEffect(() => {
    function openLinkedIssue() {
      const id = window.location.hash.match(/^#issue-(\d+)$/)?.[1];
      if (!id || loading) return;
      setQuery('');
      setCategoryFilter('all');
      setUrgencyFilter('all');
      setActiveIssue(id);
      window.history.replaceState(
        null,
        '',
        window.location.pathname + window.location.search,
      );
    }
    const timer = window.setTimeout(openLinkedIssue, 0);
    window.addEventListener('hashchange', openLinkedIssue);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('hashchange', openLinkedIssue);
    };
  }, [loading, view]);

  useEffect(() => {
    if (!activeIssue) return;
    document
      .getElementById('issue-' + activeIssue)
      ?.scrollIntoView({ block: 'nearest' });
  }, [activeIssue]);

  async function reply(event: SyntheticEvent<HTMLFormElement>, issue: Issue) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('reply');
    const replyText = typeof value === 'string' ? value.trim() : '';
    if (!replyText || sendingId) return;
    setSendingId(issue.id);
    setError('');
    try {
      const response = await fetch(
        `/api/issues/${encodeURIComponent(issue.id)}`,
        {
          method: 'PATCH',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ reply: replyText }),
        },
      );
      const body = await response.json().catch(() => ({}));
      if (response.status === 401) {
        setNeedsLogin(true);
        void sync();
        return;
      }
      if (response.ok) {
        setActiveIssue(null);
        notify({
          title: 'ตอบกลับแล้ว',
          message: `รายการ #${issue.id} · เสร็จสิ้น`,
          tone: 'success',
          href: '/dashboard/issues/answered',
        });
        if (window.location.hash === '#issue-' + issue.id)
          window.history.replaceState(
            null,
            '',
            window.location.pathname + window.location.search,
          );
        await Promise.all([load(), sync()]);
      } else {
        const message = body.error || 'ส่งคำตอบไม่สำเร็จ กรุณาลองใหม่';
        if (response.status === 409 || response.status === 502) await load();
        setError(message);
        notify({
          title: 'ยังส่งคำตอบไม่ได้',
          message,
          tone: 'urgent',
        });
      }
    } catch {
      const message = 'ยังยืนยันผลการส่งไม่ได้ กรุณาตรวจสอบคิวแล้วลองส่งคำตอบเดิม';
      setError(message);
      notify({ title: 'การเชื่อมต่อขัดข้อง', message, tone: 'urgent' });
    } finally {
      setSendingId(null);
    }
  }

  if (needsLogin) return <DashboardLogin onSuccess={load} />;
  const unanswered = view === 'unanswered';
  const hasFilters =
    Boolean(query.trim()) ||
    categoryFilter !== 'all' ||
    urgencyFilter !== 'all';
  const pageCopy = unanswered
    ? {
        title: 'แจ้งปัญหา',
        description: 'รวมทุกเรื่องที่ผู้ป่วยแจ้งและยังรอคำตอบจากพยาบาล',
      }
    : {
        title: 'ประวัติการแจ้งปัญหา',
        description: 'ประวัติเรื่องที่พยาบาลตอบกลับทาง LINE เรียบร้อยแล้ว',
      };
  return (
    <DashboardShell
      title={pageCopy.title}
      description={pageCopy.description}
      onRefresh={load}
    >
      {error && (
        <div role="alert" className={styles.error}>
          {error}
        </div>
      )}
      {!loading && (
        <div className={styles.queueSummary}>
          <Link
            href="/dashboard/issues/unanswered"
            aria-current={unanswered ? 'page' : undefined}
          >
            <Clock3 /> กำลังดำเนินการ{' '}
            <b>
              {issues.filter((issue) => issue.status !== 'answered').length}
            </b>
          </Link>
          <Link
            href="/dashboard/issues/answered"
            aria-current={!unanswered ? 'page' : undefined}
          >
            <CheckCircle2 /> เสร็จสิ้น{' '}
            <b>
              {issues.filter((issue) => issue.status === 'answered').length}
            </b>
          </Link>
        </div>
      )}
      <div className={styles.issueToolbar}>
        <label>
          <Search aria-hidden="true" />
          <input
            aria-label="ค้นหาเรื่องที่ผู้ป่วยแจ้ง"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="ค้นหาเลขรายการ ชื่อผู้ป่วย หรือหัวข้อ..."
          />
        </label>
        <label className={styles.selectFilter}>
          ประเภท
          <select
            value={categoryFilter}
            onChange={(event) => setCategoryFilter(event.target.value)}
          >
            <option value="all">ทั้งหมด</option>
            {REPORT_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </label>
        <label className={styles.selectFilter}>
          ระดับ
          <select
            value={urgencyFilter}
            onChange={(event) =>
              setUrgencyFilter(event.target.value as typeof urgencyFilter)
            }
          >
            <option value="all">ทั้งหมด</option>
            <option value="red">เร่งด่วน</option>
            <option value="yellow">เฝ้าระวัง</option>
            <option value="green">ปกติ</option>
          </select>
        </label>
        <span aria-live="polite">{visibleIssues.length} เรื่อง</span>
        {hasFilters && (
          <button
            className={styles.clearFilters}
            onClick={() => {
              setQuery('');
              setCategoryFilter('all');
              setUrgencyFilter('all');
            }}
          >
            ล้างตัวกรอง
          </button>
        )}
      </div>
      {loading ? (
        <div className={styles.loadingRows}>
          <i />
          <i />
          <i />
        </div>
      ) : error && !issues.length ? null : visibleIssues.length ? (
        <div className={styles.issueFrame}>
          <section
            className={styles.issueTableWrap}
            aria-label={pageCopy.title}
          >
            <table className={styles.issueTable}>
              <thead>
                <tr>
                  <th scope="col">รายการ</th>
                  <th scope="col">ระดับ</th>
                  <th scope="col">ผู้ป่วย</th>
                  <th scope="col">เรื่องที่แจ้ง</th>
                  <th scope="col">วันที่</th>
                  <th scope="col">สถานะ</th>
                  <th scope="col">ตรวจสอบ</th>
                </tr>
              </thead>
              <tbody>
                {visibleIssues.map((issue) => (
                  <Fragment key={issue.id}>
                    <tr
                      id={`issue-${issue.id}`}
                      className={styles.issueListRow}
                    >
                      <td aria-label={`รายการ #${issue.id}`}>
                        <div className={styles.issueNumber}>
                          <div className={styles.patientAction}>
                            <SuspensionControl
                              compact
                              patient={{
                                id: issue.patientId,
                                displayName: issue.displayName,
                                suspension: issue.suspension,
                              }}
                              reload={load}
                            />
                          </div>
                          <span>#{issue.id}</span>
                        </div>
                      </td>
                      <td>
                        <span
                          className={`${styles.tableBadge} ${styles[issue.urgency]}`}
                        >
                          {urgencyLabel[issue.urgency]}
                        </span>
                      </td>
                      <td>
                        <Link
                          className={styles.issuePatientLink}
                          href={`/dashboard/patients/${issue.patientId}`}
                        >
                          <PatientAvatar
                            name={issue.displayName}
                            avatarUrl={issue.avatarUrl}
                            className={styles.miniAvatar}
                          />
                          {issue.displayName}
                        </Link>
                      </td>
                      <td>
                        <strong>{issue.subject}</strong>
                        <small>{issue.category}</small>
                      </td>
                      <td>
                        <time dateTime={issue.createdAt}>
                          {thaiDate(issue.createdAt)}
                        </time>
                      </td>
                      <td>
                        <span
                          className={`${styles.tableBadge} ${unanswered ? styles.processing : styles.green}`}
                        >
                          {issueStatusLabel[issue.status]}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={styles.issueReviewButton}
                          aria-expanded={activeIssue === issue.id}
                          aria-controls={`issue-details-${issue.id}`}
                          onClick={() =>
                            setActiveIssue((current) =>
                              current === issue.id ? null : issue.id,
                            )
                          }
                        >
                          {activeIssue === issue.id ? 'ปิดรายละเอียด' : 'ตรวจสอบ'}
                        </button>
                      </td>
                    </tr>
                    {activeIssue === issue.id && (
                      <tr
                        id={`issue-details-${issue.id}`}
                        className={styles.issueExpandedRow}
                      >
                        <td colSpan={7}>
                          <div className={styles.issueReviewContext}>
                            <div className={styles.issueBody}>
                              <p>
                                รายการ #{issue.id} ·{' '}
                                {issueStatusLabel[issue.status]}
                              </p>
                              <h2>{issue.subject}</h2>
                              <dl className={styles.issueReviewFacts}>
                                <div>
                                  <dt>ประเภทปัญหา</dt>
                                  <dd>{issue.category || 'ยังไม่ระบุ'}</dd>
                                </div>
                                <div>
                                  <dt>เริ่มพบปัญหา</dt>
                                  <dd>{issue.onset || 'ยังไม่ระบุ'}</dd>
                                </div>
                                <div>
                                  <dt>วันที่แจ้ง</dt>
                                  <dd>{thaiDate(issue.createdAt)}</dd>
                                </div>
                              </dl>
                              <h3>ข้อความจากผู้ป่วย</h3>
                              <div className={styles.issueDetail}>
                                {issue.detail || 'ไม่มีข้อความเพิ่มเติม'}
                              </div>
                              {issue.hasImage && (
                                <IssueAttachment
                                  src={`/api/issues/${issue.id}/image`}
                                  alt="รูปประกอบจากผู้ป่วย"
                                />
                              )}
                            </div>
                            <aside
                              className={styles.issueReviewPatient}
                              aria-label="ประวัติผู้ป่วย"
                            >
                              <h3>ประวัติผู้ป่วย</h3>
                              <Link
                                className={styles.issuePatientLink}
                                href={`/dashboard/patients/${issue.patientId}`}
                              >
                                {issue.displayName}
                              </Link>
                              <dl className={styles.issueReviewFacts}>
                                <div>
                                  <dt>อายุ</dt>
                                  <dd>
                                    {issue.patientAge
                                      ? `${issue.patientAge} ปี`
                                      : 'ยังไม่ระบุ'}
                                  </dd>
                                </div>
                                <div>
                                  <dt>เบอร์โทรศัพท์</dt>
                                  <dd>{issue.patientPhone || 'ยังไม่ระบุ'}</dd>
                                </div>
                                <div>
                                  <dt>การผ่าตัดหรือการรักษา</dt>
                                  <dd>{issue.patientProcedure || 'ยังไม่ระบุ'}</dd>
                                </div>
                                <div>
                                  <dt>วันที่กลับบ้าน</dt>
                                  <dd>
                                    {thaiDate(
                                      issue.patientDischargeDate ?? null,
                                    )}
                                  </dd>
                                </div>
                              </dl>
                              <Link
                                className={styles.issueReviewHistoryLink}
                                href={`/dashboard/patients/${issue.patientId}`}
                              >
                                ดูประวัติการแจ้งปัญหาทั้งหมด →
                              </Link>
                            </aside>
                          </div>
                          {unanswered && (
                            <form
                              id={`reply-form-${issue.id}`}
                              className={styles.issueReplyForm}
                              onSubmit={(event) => reply(event, issue)}
                            >
                              <label htmlFor={`reply-${issue.id}`}>
                                คำตอบจากพยาบาล
                              </label>
                              <textarea
                                id={`reply-${issue.id}`}
                                name="reply"
                                key={issue.pendingReply ?? 'draft'}
                                defaultValue={issue.pendingReply || ''}
                                readOnly={
                                  !!issue.pendingReply || sendingId === issue.id
                                }
                                required
                                maxLength={2000}
                                placeholder="พิมพ์คำแนะนำหรือคำตอบที่จะส่งเข้า LINE ของผู้ป่วย..."
                              />
                              {issue.pendingReply && (
                                <p aria-live="polite">
                                  มีคำตอบรอยืนยันจาก LINE กรุณาตรวจข้อความก่อนลองส่งซ้ำ
                                </p>
                              )}
                              <button type="submit" disabled={!!sendingId}>
                                <Send />
                                {sendingId === issue.id
                                  ? 'กำลังส่ง…'
                                  : 'ส่งคำตอบเข้า LINE'}
                              </button>
                              <small>
                                เมื่อส่งสำเร็จ เรื่องจะย้ายไปหน้า “ตอบกลับแล้ว” อัตโนมัติ
                              </small>
                            </form>
                          )}
                          {!unanswered && (
                            <div className={styles.issueAnswered}>
                              <div>
                                <CheckCircle2 />
                                <b>คำตอบจากพยาบาล</b>
                                <time>{thaiDate(issue.repliedAt)}</time>
                              </div>
                              <p>{issue.replyText}</p>
                              <small>
                                ใช้เวลาตอบกลับ{' '}
                                {formatResponseMinutes(issue.responseMinutes)}
                              </small>
                            </div>
                          )}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>
        </div>
      ) : (
        <div className={styles.empty}>
          {unanswered ? <MessageCircleReply /> : <CheckCircle2 />}
          <h2>
            {hasFilters
              ? 'ไม่พบเรื่องที่ตรงกับตัวกรอง'
              : unanswered
                ? 'ไม่มีเรื่องที่รอตอบกลับ'
                : 'ยังไม่มีเรื่องที่ตอบกลับแล้ว'}
          </h2>
          <p>
            {hasFilters
              ? 'ลองเปลี่ยนคำค้นหา ประเภท หรือระดับความสำคัญ'
              : unanswered
                ? 'เรื่องใหม่จาก LINE จะแสดงที่หน้านี้'
                : 'เรื่องจะย้ายมาหน้านี้หลังส่งคำตอบสำเร็จ'}
          </p>
        </div>
      )}
    </DashboardShell>
  );
}
