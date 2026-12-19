'use client';

import Link from 'next/link';
import { Bell, CheckCircle2, WifiOff, ArrowRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useDashboardNotifications } from './dashboard-notifications';
import { thaiDate, urgencyLabel } from './types';
import styles from './dashboard.module.css';

export function QueueMenu() {
  const { queue, offline, sync } = useDashboardNotifications();
  const [open, setOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const urgent = queue.filter((item) => item.urgency === 'red');
  const items = [
    ...urgent,
    ...queue.filter((item) => item.urgency !== 'red'),
  ].slice(0, 5);
  useEffect(() => {
    if (!open) return;
    const close = (event: Event) => {
      if (event.target instanceof Node && !area.current?.contains(event.target))
        setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        toggle.current?.focus();
      }
    };
    document.addEventListener('keydown', escape);
    document.addEventListener('pointerdown', close);
    document.addEventListener('focusin', close);
    return () => {
      document.removeEventListener('keydown', escape);
      document.removeEventListener('pointerdown', close);
      document.removeEventListener('focusin', close);
    };
  }, [open]);
  return (
    <div className={styles.queueMenu} ref={area}>
      <button
        type="button"
        className={styles.bell}
        ref={toggle}
        aria-label={`การแจ้งเตือน รอตอบ ${queue.length} เรื่อง เร่งด่วน ${urgent.length} เรื่อง`}
        aria-expanded={open}
        aria-controls={open ? 'queue-panel' : undefined}
        onClick={() => {
          setOpen(!open);
          if (!open) void sync();
        }}
      >
        {offline ? <WifiOff /> : <Bell />}
        {queue.length > 0 && (
          <b key={queue.length} data-urgent={urgent.length > 0}>
            {queue.length > 99 ? '99+' : queue.length}
          </b>
        )}
      </button>
      {open && (
        <section
          className={styles.queuePanel}
          id="queue-panel"
          aria-label="เรื่องที่รอคำตอบ"
        >
          <header>
            <strong>เรื่องที่รอคำตอบ ({queue.length})</strong>
            <small>เร่งด่วน {urgent.length} เรื่อง</small>
          </header>
          {offline && <p role="alert">การเชื่อมต่อขัดข้อง ข้อมูลอาจไม่เป็นปัจจุบัน</p>}
          {!offline && !items.length && (
            <p>
              <CheckCircle2 /> ไม่มีเรื่องรอตอบ
            </p>
          )}
          {items.map((item) => (
            <Link
              key={item.id}
              href={`/dashboard/issues/unanswered#issue-${item.id}`}
              onClick={(event) => {
                setOpen(false);
                if (
                  window.location.pathname === '/dashboard/issues/unanswered' &&
                  !event.metaKey &&
                  !event.ctrlKey
                ) {
                  event.preventDefault();
                  window.location.hash = 'issue-' + item.id;
                }
              }}
            >
              <span className={`${styles.tableBadge} ${styles[item.urgency]}`}>
                {urgencyLabel[item.urgency]}
              </span>
              <span>
                รายการ #{item.id}
                <time dateTime={item.createdAt}>
                  {thaiDate(item.createdAt)}
                </time>
              </span>
              <ArrowRight />
            </Link>
          ))}
          <Link
            href="/dashboard/issues/unanswered"
            onClick={() => setOpen(false)}
          >
            เปิดคิวทั้งหมด <ArrowRight />
          </Link>
        </section>
      )}
    </div>
  );
}
