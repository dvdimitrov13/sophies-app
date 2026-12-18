import { DefaultScheduler, Rating, type Grade } from "ts-fsrs";
import { localDateKey } from "./streak";
import type { Flashcard, FsrsState, ReviewDirection } from "./types";

/**
 * Scheduling with FSRS (Free Spaced Repetition Scheduler), the algorithm Anki
 * uses. Each card keeps a memory state (stability, difficulty); every answer
 * updates it and picks the next due date so recall stays near 90%.
 *
 * A card has one memory state, shared by the main review and every set.
 */

export { Rating };
export type { Grade };

/** Never-studied cards the main review introduces per day. Sets have no limit. */
export const NEW_CARDS_PER_DAY = 10;

// Pinned to FSRS-7: saved memory states belong to the model that made them.
type Scheduler = DefaultScheduler<"FSRS-7">;
type SchedulerCard = ReturnType<Scheduler["newCard"]>;

let schedulerPromise: Promise<Scheduler> | null = null;
function getScheduler(): Promise<Scheduler> {
  schedulerPromise ??= DefaultScheduler<"FSRS-7">({
    version: "FSRS-7",
    desiredRetention: 0.9,
    enableFuzz: true,
  });
  return schedulerPromise;
}

function toStored(c: SchedulerCard): FsrsState {
  return {
    stability: c.stability,
    stabilityFast: c.stabilityFast,
    difficulty: c.difficulty,
    state: c.state,
    scheduleStatus: c.scheduleStatus,
    dueAt: new Date(c.dueAt).getTime(),
    lastReviewAt: c.lastReviewAt ? new Date(c.lastReviewAt).getTime() : null,
    reps: c.reps,
    lapses: c.lapses,
    scheduledDays: c.scheduledDays,
    learningStep: c.learningStep,
  };
}

function fromStored(base: SchedulerCard, s: FsrsState): SchedulerCard {
  return {
    ...base,
    ...s,
    dueAt: new Date(s.dueAt),
    lastReviewAt: s.lastReviewAt === null ? null : new Date(s.lastReviewAt),
  } as SchedulerCard;
}

/**
 * Builds a memory state for a card reviewed only with the old SM-2 code, so
 * its progress carries over: the SM-2 interval becomes the stability and the
 * ease factor (1.3 hard … 2.5+ easy) maps onto FSRS difficulty (10 … 1).
 */
export function migrateFromSm2(card: Flashcard): FsrsState | null {
  if (card.repetitions === 0 || card.lastReviewDate === null) return null;
  const difficulty = Math.min(10, Math.max(1, 5 - (card.easeFactor - 2.5) * 4));
  return {
    stability: Math.max(1, card.interval),
    stabilityFast: Math.max(1, card.interval),
    difficulty,
    state: 2,
    scheduleStatus: "review",
    dueAt: card.nextReviewDate,
    lastReviewAt: card.lastReviewDate,
    reps: card.repetitions,
    lapses: 0,
    scheduledDays: card.interval,
    learningStep: 0,
  };
}

/** The card's FSRS state, migrating SM-2 progress when that is newer. */
function currentState(card: Flashcard): FsrsState | null {
  const stored = card.fsrs;
  // A review made by older code updates lastReviewDate but not `fsrs`.
  const sm2IsNewer =
    card.lastReviewDate !== null &&
    (stored?.lastReviewAt ?? 0) < card.lastReviewDate;
  if (stored && !sm2IsNewer) return stored;
  return migrateFromSm2(card) ?? stored ?? null;
}

/** The card as FSRS sees it. The id seeds the fuzz, so previews match ratings. */
function schedulerInput(scheduler: Scheduler, card: Flashcard, now: Date): SchedulerCard {
  const base = { ...scheduler.newCard({ now }), cardId: card.id };
  const state = currentState(card);
  return state ? fromStored(base, state) : base;
}

export async function reviewCard(
  card: Flashcard,
  grade: Grade,
  now = new Date()
): Promise<Flashcard> {
  const scheduler = await getScheduler();
  const input = schedulerInput(scheduler, card, now);
  const { card: next } = scheduler.review({ card: input, now, grade });
  const fsrs = toStored(next);

  return {
    ...card,
    fsrs,
    interval: Math.max(0, Math.round(fsrs.scheduledDays)),
    repetitions: fsrs.reps,
    nextReviewDate: fsrs.dueAt,
    lastReviewDate: now.getTime(),
    ...(isNew(card) ? { firstReviewedAt: now.getTime() } : {}),
  };
}

/** Milliseconds until the card would come back, for each of the four ratings. */
export async function previewIntervals(
  card: Flashcard,
  now = new Date()
): Promise<Record<Grade, number>> {
  const scheduler = await getScheduler();
  const out = {} as Record<Grade, number>;
  for (const item of scheduler.preview({ card: schedulerInput(scheduler, card, now), now })) {
    out[item.grade] = new Date(item.card.dueAt).getTime() - now.getTime();
  }
  return out;
}

/** Short label for a wait, like Anki's buttons: 1m, 14h, 5d, 1.8mo, 1.2y. */
export function formatInterval(ms: number): string {
  const minutes = ms / 60_000;
  if (minutes < 59.5) return `${Math.max(1, Math.round(minutes))}m`;
  const hours = minutes / 60;
  if (hours < 23.5) return `${Math.round(hours)}h`;
  const days = hours / 24;
  if (days < 30) return `${Math.max(1, Math.round(days))}d`;
  const trim = (n: number) => n.toFixed(1).replace(/\.0$/, "");
  if (days < 365) return `${trim(days / 30.4)}mo`;
  return `${trim(days / 365)}y`;
}

export function isNew(card: Flashcard): boolean {
  return card.lastReviewDate === null;
}

export function isDue(card: Flashcard, now = Date.now()): boolean {
  return !isNew(card) && card.nextReviewDate <= now;
}

const byDueDate = (a: Flashcard, b: Flashcard) => a.nextReviewDate - b.nextReviewDate;

/**
 * The main review: every due card from every set, then today's share of new
 * cards. Cards first studied today in a set use up that share too.
 */
export function getMainQueue(cards: Flashcard[], now = Date.now()): Flashcard[] {
  const today = localDateKey(new Date(now));
  const startedToday = cards.filter(
    (c) => c.firstReviewedAt && localDateKey(new Date(c.firstReviewedAt)) === today
  ).length;
  const newLeft = Math.max(0, NEW_CARDS_PER_DAY - startedToday);
  return [
    ...cards.filter((c) => isDue(c, now)).sort(byDueDate),
    ...cards.filter(isNew).sort(byDueDate).slice(0, newLeft),
  ];
}

/** A set's cards: due first, then new, then the rest, soonest due first. */
export function getSetQueue(cards: Flashcard[], limit: number, now = Date.now()): Flashcard[] {
  const queue = [
    ...cards.filter((c) => isDue(c, now)).sort(byDueDate),
    ...cards.filter(isNew).sort(byDueDate),
    ...cards.filter((c) => !isNew(c) && !isDue(c, now)).sort(byDueDate),
  ];
  return limit > 0 ? queue.slice(0, limit) : queue;
}

export function stabilityOf(card: Flashcard): number {
  return currentState(card)?.stability ?? 0;
}

export function chooseDirection(card: Flashcard): ReviewDirection {
  // Better-remembered cards more often get the harder direction (EN → BG).
  const prob = Math.min(0.85, Math.max(0.3, 0.3 + stabilityOf(card) / 30));
  return Math.random() < prob ? "en-to-bg" : "bg-to-en";
}

export function createCard(
  englishWord: string,
  bulgarianWord: string,
  bulgarianSentence: string,
  englishSentence: string,
  topic: string
): Flashcard {
  return {
    id: crypto.randomUUID(),
    englishWord: englishWord.toLowerCase().trim(),
    bulgarianWord,
    bulgarianSentence,
    englishSentence,
    topic,
    createdAt: Date.now(),
    easeFactor: 2.5,
    interval: 0,
    repetitions: 0,
    nextReviewDate: Date.now(),
    lastReviewDate: null,
  };
}
