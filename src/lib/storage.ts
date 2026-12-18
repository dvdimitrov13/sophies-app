import { DirectionPref, Flashcard, UserStats } from "./types";
import type { TopicMeta } from "./topics";
import { localDateKey } from "./streak";

const EMPTY_STATS: UserStats = {
  currentStreak: 0,
  longestStreak: 0,
  lastStudyDate: null,
  directionPref: "mixed",
};

export async function loadCards(): Promise<Flashcard[]> {
  const res = await fetch("/api/cards");
  if (!res.ok) return [];
  return res.json();
}

export async function addCard(card: Flashcard): Promise<{ error?: string }> {
  const res = await fetch("/api/cards", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(card),
  });
  if (!res.ok) {
    const data = await res.json();
    return { error: data.error || "Failed to save card" };
  }
  return {};
}

/** Adds several cards at once; the server skips words already in the deck. */
export async function importCards(
  cards: Flashcard[]
): Promise<{ added: Flashcard[]; error?: string }> {
  try {
    const res = await fetch("/api/cards/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cards }),
    });
    const data = await res.json().catch(() => ({}));
    const added: Flashcard[] = Array.isArray(data.added) ? data.added : [];
    if (!res.ok) {
      return { added, error: data.error || "Couldn't add the words. Please try again." };
    }
    return { added };
  } catch {
    return { added: [], error: "Couldn't reach the server. Please try again." };
  }
}

export async function loadTopics(): Promise<TopicMeta[]> {
  const res = await fetch("/api/topics");
  if (!res.ok) return [];
  return res.json();
}

/** Saves new topics the generator created; returns every custom topic. */
export async function saveTopics(topics: TopicMeta[]): Promise<TopicMeta[] | null> {
  const res = await fetch("/api/topics", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ topics }),
  });
  if (!res.ok) return null;
  return res.json();
}

// Ratings come quickly, so saves for the same card wait their turn: an older
// save that is being retried can't land on top of a newer one.
const pendingSaves = new Map<string, Promise<boolean>>();

/** Saves a card's schedule (not its wording). Resolves to false if it failed. */
export function saveSchedule(card: Flashcard): Promise<boolean> {
  const { id, fsrs, interval, repetitions, nextReviewDate, lastReviewDate, firstReviewedAt } = card;
  const body = JSON.stringify({
    id, fsrs, interval, repetitions, nextReviewDate, lastReviewDate, firstReviewedAt,
  });
  const save = (pendingSaves.get(id) ?? Promise.resolve(true)).then(async () => {
    for (let attempt = 0; attempt < 4; attempt++) {
      if (attempt > 0) await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      try {
        const res = await fetch("/api/cards", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body,
          keepalive: true, // finish even if the tab is closed straight after
        });
        if (res.ok && !res.redirected) return true;
      } catch {
        // Offline or the server is waking up: try again.
      }
    }
    return false;
  });
  pendingSaves.set(id, save);
  save.finally(() => {
    if (pendingSaves.get(id) === save) pendingSaves.delete(id);
  });
  return save;
}

async function putStats(body: object): Promise<UserStats | null> {
  const res = await fetch("/api/stats", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  return res.json();
}

export async function loadStats(): Promise<UserStats> {
  const res = await fetch("/api/stats");
  if (!res.ok) return EMPTY_STATS;
  return { ...EMPTY_STATS, ...(await res.json()) };
}

/** Marks today as a study day for the streak. */
export function recordStudyDay(): Promise<UserStats | null> {
  return putStats({ studiedOn: localDateKey() });
}

export function saveDirectionPref(directionPref: DirectionPref): Promise<UserStats | null> {
  return putStats({ directionPref });
}

export function isDuplicate(cards: Flashcard[], englishWord: string): boolean {
  const normalized = englishWord.toLowerCase().trim();
  return cards.some((c) => c.englishWord === normalized);
}

export function getTopics(cards: Flashcard[]): string[] {
  const topics = new Set(cards.map((c) => c.topic));
  return Array.from(topics).sort();
}

export function getCardsByTopic(
  cards: Flashcard[],
  topic: string
): Flashcard[] {
  return cards.filter((c) => c.topic === topic);
}
