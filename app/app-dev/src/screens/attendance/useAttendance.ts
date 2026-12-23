import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { request, uuid } from '@/services/api/client';
import { sessionGeneration } from '@/services/api/session';
import type { Board } from './AttendanceBoard';

export function useAttendance(ready: boolean, user: string | null, refresh: () => void) {
  const generation = sessionGeneration();
  const [checked, setChecked] = useState(false);
  const [board, setBoard] = useState<Board>();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const seen = useRef('');
  const intent = useRef('');
  const flight = useRef(false);
  const owner = useRef(user);
  const storageKey = 'attendance.seen.' + user;

  useEffect(() => {
    owner.current = user;
    setChecked(false);
    setBoard(undefined);
    setOpen(false);
    setError(false);
    setBusy(false);
    seen.current = '';
    intent.current = '';
    flight.current = false;
  }, [user, generation]);

  useEffect(() => {
    if (!ready || !user) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;
    void (async () => {
      try {
        const [{ board: next }, remembered] = await Promise.all([
          request<{ board: Board }>('/me/rewards', { generation }),
          AsyncStorage.getItem(storageKey).catch(() => null),
        ]);
        if (cancelled || flight.current || next.slots.length !== 7) return;
        setBoard(next.attendanceEnabled === false ? undefined : next);
        if (next.attendanceEnabled === false) setOpen(false);
        if (
          next.attendanceEnabled !== false &&
          !next.attended &&
          !next.viewed &&
          remembered !== next.day &&
          seen.current !== next.day
        ) {
          setOpen(true);
        }
        const change = Date.parse(next.day + 'T00:00:00Z') + 86400000;
        if (Number.isFinite(change))
          timer = setTimeout(
            () => setReload((n) => n + 1),
            Math.min(86400000, Math.max(60000, change - Date.now() + 1000)),
          );
      } catch {
        if (!cancelled) timer = setTimeout(() => setReload((n) => n + 1), 30000);
      } finally {
        if (!cancelled) setChecked(true);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [ready, user, generation, storageKey, reload]);

  const available = ready && user && owner.current === user ? board : undefined;
  const visible = open ? available : undefined;
  useEffect(() => {
    if (!visible || seen.current === visible.day) return;
    seen.current = visible.day;
    void AsyncStorage.setItem(storageKey, visible.day).catch(() => {});
    if (!visible.viewed)
      void request('/me/rewards/viewed', {
        method: 'POST',
        body: { day: visible.day },
        generation,
      }).catch(() => {});
  }, [visible, storageKey, generation]);

  function close() {
    if (!flight.current) setOpen(false);
  }
  async function claim() {
    if (!visible || visible.attended || flight.current || generation !== sessionGeneration())
      return;
    flight.current = true;
    setBusy(true);
    setError(false);
    try {
      intent.current ||= uuid();
      const result = await request<Board>('/me/rewards/attendance', {
        method: 'POST',
        generation,
        idempotencyKey: intent.current,
      });
      if (generation !== sessionGeneration()) return;
      intent.current = '';
      setBoard(result.attendanceEnabled === false ? undefined : result);
      if (result.attended) refresh();
    } catch {
      if (generation === sessionGeneration()) setError(true);
    } finally {
      if (generation === sessionGeneration()) {
        flight.current = false;
        setBusy(false);
      }
    }
  }
  return {
    checked: checked && owner.current === user,
    entry: available ? { open: () => setOpen(true), pending: !available.attended } : null,
    reload: () => setReload((n) => n + 1),
    visible,
    busy,
    error,
    claim,
    close,
  };
}
