/**
 * Finds a card's key word inside its sentence so it can be highlighted.
 * Tries the exact word or phrase first, then an inflected form that shares
 * its stem ("eat" → "eating"). Returns null when neither is there.
 */
export function findKeyWord(
  sentence: string,
  keyWord: string
): { start: number; end: number } | null {
  const target = keyWord.trim().toLowerCase();
  if (!target) return null;

  const escaped = target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  const exact = new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "iu").exec(sentence);
  if (exact) return { start: exact.index, end: exact.index + exact[0].length };

  if (/\s/.test(target) || target.length < 3) return null;
  const stem = target.slice(0, Math.max(3, target.length - 2));
  let best: { start: number; end: number; gap: number } | null = null;
  for (const m of sentence.matchAll(/\p{L}+/gu)) {
    if (!m[0].toLowerCase().startsWith(stem)) continue;
    const gap = Math.abs(m[0].length - target.length);
    if (gap > 4 || (best && best.gap <= gap)) continue;
    best = { start: m.index, end: m.index + m[0].length, gap };
  }
  return best && { start: best.start, end: best.end };
}
