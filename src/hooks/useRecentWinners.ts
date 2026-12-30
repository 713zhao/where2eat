import { useState } from 'react';
import type { Restaurant } from '../types';

const STORAGE_KEY = 'where2eat.winners.v1';
const DAY_MS = 24 * 60 * 60 * 1000;
const KEEP_DAYS = 7;
/** Spins this close together are one meal: only the last winner counts, and it can still win again. */
const SAME_MEAL_MS = 3 * 60 * 60 * 1000;

interface Pick {
  id: string;
  name: string;
  at: number;
}

const startOfDay = (time: number) => new Date(time).setHours(0, 0, 0, 0);
const daysAgo = (at: number, now: number) => Math.round((startOfDay(now) - startOfDay(at)) / DAY_MS);

function load(): Pick[] {
  try {
    const list: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((p) => p?.id && p?.name && daysAgo(p.at, Date.now()) < KEEP_DAYS) : [];
  } catch {
    return [];
  }
}

/** Where the wheel sent people lately, so it can leave those places out for a few days. */
export function useRecentWinners() {
  const [picks, setPicks] = useState<Pick[]>(load);

  function change(next: Pick[]) {
    setPicks(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // unavailable (private mode, quota) - still works for this session
    }
  }

  return {
    recordWinner: (r: Restaurant) => {
      if (r.isMock) return;
      const now = Date.now();
      change([...picks.filter((p) => p.id !== r.id && now - p.at >= SAME_MEAL_MS), { id: r.id, name: r.name, at: now }]);
    },
    forgetWinner: (id: string) => change(picks.filter((p) => p.id !== id)),
    /** Places picked at an earlier meal, today or in the last `days` days (today included). */
    pickedWithin: (days: number, now: number) =>
      new Set(picks.filter((p) => now - p.at >= SAME_MEAL_MS && daysAgo(p.at, now) < days).map((p) => p.id)),
  };
}
