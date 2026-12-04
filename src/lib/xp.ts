/** Example progression curve used by the landing demo (final balancing is TBD). */
export const xpForLevel = (level: number) => Math.round(100 * Math.pow(level, 1.5));

export function levelProgress(totalXp: number) {
  let level = 1;
  let acc = 0;
  while (acc + xpForLevel(level) <= totalXp) {
    acc += xpForLevel(level);
    level++;
  }
  const need = xpForLevel(level);
  return { level, into: totalXp - acc, need, ratio: (totalXp - acc) / need };
}
