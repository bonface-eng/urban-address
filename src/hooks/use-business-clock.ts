'use client';

import { useEffect, useMemo, useState } from 'react';

const BUSINESS_TIMEZONE = 'Africa/Nairobi';

function getTimeZoneParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(p => p.type === type)?.value || '';
  return {
    year: Number(get('year')),
    month: Number(get('month')),
    day: Number(get('day')),
    weekday: get('weekday'),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
  };
}

const WEEKDAY_INDEX: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function getTimeZoneOffsetMs(timeZone: string, date: Date) {
  const p = getTimeZoneParts(date, timeZone);
  const asUTC = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return asUTC - date.getTime();
}

/** Midnight (00:00:00) for the given calendar day in `timeZone`, returned as UTC ms. */
function zonedStartOfDayMs(timeZone: string, year: number, month: number, day: number) {
  const utcGuess = Date.UTC(year, month - 1, day, 0, 0, 0);
  const offset = getTimeZoneOffsetMs(timeZone, new Date(utcGuess));
  // second pass handles DST edge cases (Nairobi has no DST, but keep correct)
  const utcGuess2 = utcGuess - offset;
  const offset2 = getTimeZoneOffsetMs(timeZone, new Date(utcGuess2));
  return offset === offset2 ? utcGuess2 : utcGuess - offset2;
}

/**
 * Keeps business-day boundaries current for pages left open across midnight,
 * and refreshes immediately when the tab regains focus.
 *
 * Business timezone: Africa/Nairobi (UTC+3, no DST).
 */
export function useBusinessClock(timeZone: string = BUSINESS_TIMEZONE) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const refresh = () => setNow(Date.now());
    const interval = window.setInterval(refresh, 30_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);

  return useMemo(() => {
    const current = new Date(now);
    const parts = getTimeZoneParts(current, timeZone);
    const startOfToday = zonedStartOfDayMs(timeZone, parts.year, parts.month, parts.day);
    const startOfMonth = zonedStartOfDayMs(timeZone, parts.year, parts.month, 1);
    const dayOfWeek = WEEKDAY_INDEX[parts.weekday] ?? current.getDay();
    return {
      now,
      startOfToday,
      startOfMonth,
      dayOfWeek,
      timeZone,
    };
  }, [now, timeZone]);
}

export { BUSINESS_TIMEZONE, getTimeZoneParts, zonedStartOfDayMs };
