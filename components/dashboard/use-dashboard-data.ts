'use client';

import { useCallback, useEffect, useState } from 'react';
import type { DashboardSummary } from './types';

export function useDashboardData() {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/dashboard', { cache: 'no-store' });
      if (response.status === 401) {
        setNeedsLogin(true);
        setLoading(false);
        return false;
      }
      if (!response.ok) throw new Error('load failed');
      setData(await response.json());
      setNeedsLogin(false);
      setError('');
      return true;
    } catch {
      setError('โหลดข้อมูลไม่สำเร็จ กรุณาลองใหม่');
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

  return { data, needsLogin, error, loading, load };
}
