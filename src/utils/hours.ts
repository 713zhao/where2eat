/** Opening times as [from, to] in minutes since Sunday 00:00, in the place's own time. */
export type OpeningHours = Array<[number, number]>;

const WEEK = 7 * 24 * 60;

export interface GooglePeriod {
  open?: { day: number; hour: number; minute: number };
  /** Missing when a place never closes. */
  close?: { day: number; hour: number; minute: number };
}

export function hoursFromGoogle(periods: GooglePeriod[] | undefined): OpeningHours | undefined {
  if (!Array.isArray(periods)) return undefined;
  const at = (p: { day?: number; hour?: number; minute?: number }) =>
    (p.day ?? 0) * 1440 + (p.hour ?? 0) * 60 + (p.minute ?? 0);
  return periods.flatMap(({ open, close }): OpeningHours => {
    if (!open) return [];
    if (!close) return [[0, WEEK]];
    const from = at(open);
    const to = at(close);
    return [[from, to > from ? to : to + WEEK]]; // Saturday night into Sunday
  });
}

/** Null when the opening hours aren't known. Only right near the user, where the phone's clock is the local time. */
export function isOpenAt(hours: OpeningHours | undefined, time: number): boolean | null {
  if (!hours) return null;
  const d = new Date(time);
  const now = d.getDay() * 1440 + d.getHours() * 60 + d.getMinutes();
  return hours.some(([from, to]) => (now >= from && now < to) || (now + WEEK >= from && now + WEEK < to));
}
