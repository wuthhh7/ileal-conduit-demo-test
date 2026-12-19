'use client';

import Link from 'next/link';
import { BellRing, CheckCircle2, CircleAlert, X } from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { DashboardLogin } from './dashboard-login';
import type { Urgency } from './types';
type QueueItem = { id: string; urgency: Urgency; createdAt: string };
import styles from './dashboard.module.css';

type NotificationTone = 'info' | 'success' | 'urgent';

type NotificationInput = {
  title: string;
  message: string;
  tone?: NotificationTone;
  href?: string;
};

type DashboardToast = NotificationInput & {
  id: number;
  closing: boolean;
};

type NotificationContextValue = {
  notify: (notification: NotificationInput) => void;
  dismiss: (id: number) => void;
  toasts: DashboardToast[];
  queue: QueueItem[];
  offline: boolean;
  sync: () => Promise<void>;
};

const NOTIFICATION_EVENT = 'ilieal:dashboard-notification';

const NotificationContext = createContext<NotificationContextValue | null>(
  null,
);

export function DashboardNotificationProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [toasts, setToasts] = useState<DashboardToast[]>([]);
  const [queue, setQueue] = useState<QueueItem[]>([]);
  const [offline, setOffline] = useState(false);
  const [locked, setLocked] = useState<boolean | null>(null);
  const active = useRef<AbortController | null>(null);
  const nextId = useRef(0);
  const timers = useRef(new Map<number, number[]>());
  const knownIssueIds = useRef<Set<string> | null>(null);

  const dismiss = useCallback((id: number) => {
    timers.current.get(id)?.forEach((timer) => window.clearTimeout(timer));
    setToasts((current) =>
      current.map((toast) =>
        toast.id === id ? { ...toast, closing: true } : toast,
      ),
    );
    const removeTimer = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
      timers.current.delete(id);
    }, 220);
    timers.current.set(id, [removeTimer]);
  }, []);

  const notify = useCallback(
    ({ tone = 'info', ...notification }: NotificationInput) => {
      const id = ++nextId.current;
      setToasts((current) => [
        ...current.slice(-2),
        { id, tone, closing: false, ...notification },
      ]);
      if (tone === 'urgent' && notification.href) return;
      const dismissTimer = window.setTimeout(
        () => dismiss(id),
        tone === 'urgent' ? 9000 : 5200,
      );
      timers.current.set(id, [dismissTimer]);
    },
    [dismiss],
  );

  const sync = useCallback(async () => {
    active.current?.abort();
    const controller = new AbortController();
    active.current = controller;
    try {
      const response = await fetch('/api/dashboard/notifications', {
        cache: 'no-store',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(9000)]),
      });
      if (controller.signal.aborted) return;
      if (response.status === 401) {
        knownIssueIds.current = null;
        setQueue([]);
        setToasts([]);
        setLocked(true);
        return;
      }
      if (!response.ok) throw new Error('Queue unavailable');
      const { issues } = (await response.json()) as { issues: QueueItem[] };
      if (controller.signal.aborted) return;
      const previous = knownIssueIds.current;
      const ids = new Set(issues.map((issue) => issue.id));
      if (previous) {
        const added = issues.filter((issue) => !previous.has(issue.id));
        if (added.length) {
          const urgent = added.some((issue) => issue.urgency === 'red');
          notify({
            title: urgent ? 'มีเรื่องเร่งด่วนใหม่' : 'มีเรื่องใหม่จาก LINE',
            message:
              added.length === 1
                ? `รายการ #${added[0].id} รอคำตอบจากพยาบาล`
                : `มีเรื่องเข้ามาใหม่ ${added.length} เรื่อง`,
            tone: urgent ? 'urgent' : 'info',
            href:
              '/dashboard/issues/unanswered' +
              (added.length === 1 ? '#issue-' + added[0].id : ''),
          });
        }
        if (added.length || previous.size !== ids.size)
          window.dispatchEvent(new Event('dashboard:queue-change'));
        setToasts((current) =>
          current.filter(
            (item) =>
              !item.href?.includes('#issue-') ||
              ids.has(item.href.split('#issue-')[1]),
          ),
        );
      }
      knownIssueIds.current = ids;
      setQueue(issues);
      setOffline(false);
      setLocked(false);
    } catch {
      if (!controller.signal.aborted) {
        setOffline(true);
      }
    } finally {
      if (active.current === controller) active.current = null;
    }
  }, [notify]);

  useEffect(() => {
    const activeTimers = timers.current;
    const check = () => {
      if (!locked && !document.hidden && !active.current) void sync();
    };
    const initial = window.setTimeout(() => {
      if (!knownIssueIds.current) check();
    }, 0);
    const timer = window.setInterval(check, 10_000);
    const pageShow = (event: PageTransitionEvent) => {
      if (event.persisted) void sync();
    };
    window.addEventListener('pageshow', pageShow);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      active.current?.abort();
      active.current = null;
      window.clearTimeout(initial);
      window.clearInterval(timer);
      window.removeEventListener('online', check);
      window.removeEventListener('pageshow', pageShow);
      document.removeEventListener('visibilitychange', check);
      for (const values of activeTimers.values())
        values.forEach(window.clearTimeout);
      activeTimers.clear();
    };
  }, [sync, locked]);

  useEffect(() => {
    const handleNotification = (event: Event) => {
      const notification = (event as CustomEvent<NotificationInput>).detail;
      if (notification?.title && notification?.message) notify(notification);
    };
    window.addEventListener(NOTIFICATION_EVENT, handleNotification);
    return () =>
      window.removeEventListener(NOTIFICATION_EVENT, handleNotification);
  }, [notify]);

  return (
    <NotificationContext.Provider
      value={{ notify, dismiss, toasts, queue, offline, sync }}
    >
      {locked === null ? (
        <main className={styles.loginPage} aria-busy={!offline}>
          {offline ? (
            <div role="alert">
              ตรวจสอบสิทธิ์ไม่ได้{' '}
              <button
                className={styles.clearFilters}
                onClick={() => void sync()}
              >
                ลองอีกครั้ง
              </button>
            </div>
          ) : (
            'กำลังตรวจสอบสิทธิ์…'
          )}
        </main>
      ) : locked ? (
        <DashboardLogin
          onSuccess={async () => {
            await sync();
            if (!knownIssueIds.current) throw new Error('Queue unavailable');
          }}
        />
      ) : (
        children
      )}
    </NotificationContext.Provider>
  );
}

export function useDashboardNotifications() {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      'useDashboardNotifications must be used within DashboardNotificationProvider',
    );
  }
  return context;
}

export function DashboardToastViewport() {
  const { dismiss, toasts } = useDashboardNotifications();

  return (
    <section
      className={styles.toastViewport}
      aria-label="การแจ้งเตือน"
      aria-live="polite"
      aria-relevant="additions"
    >
      {toasts.map((toast) => {
        const Icon =
          toast.tone === 'success'
            ? CheckCircle2
            : toast.tone === 'urgent'
              ? CircleAlert
              : BellRing;
        return (
          <article
            key={toast.id}
            role={toast.tone === 'urgent' ? 'alert' : 'status'}
            className={`${styles.dashboardToast} ${styles[`toast_${toast.tone}`]}`}
            data-state={toast.closing ? 'closing' : 'open'}
          >
            <span className={styles.toastIcon}>
              <Icon />
            </span>
            <div className={styles.toastCopy}>
              <b>{toast.title}</b>
              <p>{toast.message}</p>
              {toast.href && (
                <Link href={toast.href} onClick={() => dismiss(toast.id)}>
                  เปิดดูรายละเอียด
                </Link>
              )}
            </div>
            <button
              type="button"
              className={styles.toastDismiss}
              onClick={() => dismiss(toast.id)}
              aria-label={`ปิดการแจ้งเตือน ${toast.title}`}
            >
              <X />
            </button>
          </article>
        );
      })}
    </section>
  );
}
