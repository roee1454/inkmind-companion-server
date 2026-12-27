export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** A date `days` ahead at 12:00 (so DST never moves it to another day). */
export const inDays = (days: number): Date => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  d.setHours(12, 0, 0, 0);
  return d;
};

export const openAllWeek = (start = '09:00', end = '20:00') =>
  [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
    dayOfWeek,
    startTime: start,
    endTime: end,
  }));

/**
 * What the model would give as `slotText` for test words like "24.12 בשעה 10:00" (BC-096): the next such date.
 * The code itself reads no customer words.
 */
export const modelSlot = (words: string, from = new Date()): string => {
  const m = /^(\d{1,2})\.(\d{1,2})(?: (?:(?:בשעה |ב־?-?)(\d{1,2})(?::(\d{2}))?|(בצהריים)))?$/u.exec(words);
  if (!m) throw new Error(`modelSlot cannot read "${words}"`);
  const [, day, month, hour, minute, noon] = m;
  const date = new Date(from.getFullYear(), Number(month) - 1, Number(day));
  if (ymd(date) < ymd(from)) date.setFullYear(date.getFullYear() + 1);
  const time = hour ? ` ${hour.padStart(2, '0')}:${minute ?? '00'}` : noon ? ' noon' : '';
  return `${ymd(date)}${time}`;
};
