"use client";

import { useEffect, useRef, useState } from "react";
import { DirectionPref, Flashcard, ReviewDirection } from "@/lib/types";
import {
  Rating,
  chooseDirection,
  formatInterval,
  previewIntervals,
  reviewCard,
  type Grade,
} from "@/lib/spaced-repetition";
import { findKeyWord } from "@/lib/key-word";

interface Props {
  /** Every card, kept up to date by the parent. */
  cards: Flashcard[];
  /** Cards to study, in order. Captured when the session starts. */
  queue: Flashcard[];
  title: string;
  directionPref: DirectionPref;
  onDirectionChange: (pref: DirectionPref) => void;
  /** Called with the rescheduled card after each rating. */
  onRated: (card: Flashcard) => void;
  onRestart: () => void;
  restartLabel: string;
  onExit?: () => void;
  empty?: React.ReactNode;
}

const RATINGS: { grade: Grade; label: string; button: string; dot: string }[] = [
  {
    grade: Rating.Again,
    label: "Again",
    button:
      "bg-red-100 text-red-900 hover:bg-red-200 dark:bg-red-400/15 dark:text-red-200 dark:hover:bg-red-400/25",
    dot: "bg-red-400",
  },
  {
    grade: Rating.Hard,
    label: "Hard",
    button:
      "bg-amber-100 text-amber-900 hover:bg-amber-200 dark:bg-amber-400/15 dark:text-amber-200 dark:hover:bg-amber-400/25",
    dot: "bg-amber-400",
  },
  {
    grade: Rating.Good,
    label: "Good",
    button: "bg-lime-400 text-on-lime hover:bg-lime-300",
    dot: "bg-lime-400",
  },
  {
    grade: Rating.Easy,
    label: "Easy",
    button:
      "bg-sky-100 text-sky-900 hover:bg-sky-200 dark:bg-sky-400/15 dark:text-sky-200 dark:hover:bg-sky-400/25",
    dot: "bg-sky-400",
  },
];

const DIRECTION_OPTIONS: { value: DirectionPref; label: string; title: string }[] = [
  { value: "en-to-bg", label: "EN → BG", title: "Always show English first" },
  { value: "bg-to-en", label: "BG → EN", title: "Always show Bulgarian first" },
  { value: "mixed", label: "Mixed", title: "Mix both; well-known words lean EN → BG" },
];

function DirectionSwitch({
  value,
  onChange,
}: {
  value: DirectionPref;
  onChange: (pref: DirectionPref) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Card direction"
      className="flex rounded-full bg-ink/[0.05] p-0.5 text-xs"
    >
      {DIRECTION_OPTIONS.map((o) => (
        <button
          key={o.value}
          role="radio"
          aria-checked={value === o.value}
          title={o.title}
          onClick={(e) => {
            onChange(o.value);
            // After a mouse click, let Space flip the card again.
            if (e.detail > 0) e.currentTarget.blur();
          }}
          className={`rounded-full px-3 py-1.5 font-semibold transition-colors sm:px-2.5 sm:py-1 ${
            value === o.value ? "bg-night text-lime-300" : "text-muted hover:text-ink"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A sentence with its key word highlighted. */
function Sentence({ text, keyWord, lang }: { text: string; keyWord: string; lang: string }) {
  const found = findKeyWord(text, keyWord);
  return (
    <p
      lang={lang}
      className="text-2xl leading-snug font-medium text-balance sm:text-3xl sm:leading-snug"
    >
      {found ? (
        <>
          {text.slice(0, found.start)}
          <mark className="rounded-lg bg-lime-300 box-decoration-clone px-1.5 py-0.5 font-bold text-on-lime">
            {text.slice(found.start, found.end)}
          </mark>
          {text.slice(found.end)}
        </>
      ) : (
        text
      )}
    </p>
  );
}

interface Current {
  id: string;
  /** The side to show first when the switch is on Mixed. */
  mixedDirection: ReviewDirection;
}

function present(card: Flashcard): Current {
  return { id: card.id, mixedDirection: chooseDirection(card) };
}

export default function ReviewSession({
  cards,
  queue,
  title,
  directionPref,
  onDirectionChange,
  onRated,
  onRestart,
  restartLabel,
  onExit,
  empty,
}: Props) {
  const [total] = useState(queue.length);
  const [current, setCurrent] = useState<Current | null>(() =>
    queue.length > 0 ? present(queue[0]) : null
  );
  // Cards not shown yet, and cards rated Again that come back this session.
  const [waiting, setWaiting] = useState<string[]>(() => queue.slice(1).map((c) => c.id));
  const [again, setAgain] = useState<{ id: string; dueAt: number }[]>([]);
  const [counts, setCounts] = useState<Partial<Record<Grade, number>>>({});

  // Set once the answer is showing; keeps the direction fixed until rated.
  const [revealed, setRevealed] = useState<ReviewDirection | null>(null);
  const [intervals, setIntervals] = useState<Record<Grade, number> | null>(null);
  const rating = useRef(false);

  const card = current && cards.find((c) => c.id === current.id);
  const direction =
    revealed ?? (directionPref === "mixed" ? current?.mixedDirection : directionPref);

  async function reveal() {
    if (!card || !direction || revealed) return;
    setRevealed(direction);
    setIntervals(await previewIntervals(card));
  }

  async function rate(grade: Grade) {
    // One rating per card, however fast the button is tapped.
    if (!card || !revealed || rating.current) return;
    rating.current = true;
    try {
      const updated = await reviewCard(card, grade);
      onRated(updated);
      setCounts((prev) => ({ ...prev, [grade]: (prev[grade] ?? 0) + 1 }));

      const comingBack =
        grade === Rating.Again
          ? [...again, { id: card.id, dueAt: updated.nextReviewDate }]
          : again;
      // A forgotten card returns once its wait is over, or when nothing else is left.
      const ready =
        comingBack.find((a) => a.dueAt <= Date.now()) ??
        (waiting.length === 0 ? comingBack[0] : undefined);
      const nextId = ready?.id ?? waiting[0];
      const next = nextId === card.id ? updated : cards.find((c) => c.id === nextId);

      setAgain(ready ? comingBack.filter((a) => a !== ready) : comingBack);
      if (!ready) setWaiting(waiting.slice(1));
      setCurrent(next ? present(next) : null);
      setRevealed(null);
      setIntervals(null);
    } finally {
      rating.current = false;
    }
  }

  // Space or Enter shows the answer; 1–4 rate it, as in Anki.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (!revealed && (e.key === " " || e.key === "Enter")) {
        if ((e.target as HTMLElement).closest?.("button, a, input")) return;
        e.preventDefault();
        reveal();
      } else if (revealed && /^[1-4]$/.test(e.key)) {
        rate(Number(e.key) as Grade);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (total === 0) return <>{empty}</>;

  if (!card || !direction) {
    const ratings = Object.values(counts).reduce((a, b) => a + b, 0);
    return (
      <div className="mx-auto max-w-lg">
        <div className="surface overflow-hidden">
          <div className="bg-night px-6 pt-8 pb-7 text-center text-white">
            <p className="eyebrow text-lime-300/80">Session complete</p>
            <p className="mt-2 text-6xl font-bold tracking-tight text-lime-300">{total}</p>
            <p className="mt-1 text-white/60">
              {total === 1 ? "card" : "cards"} studied
              {ratings > total && ` · ${ratings} ratings`}
            </p>
          </div>
          <div className="grid grid-cols-4 divide-x divide-ink/5 border-b border-ink/5">
            {RATINGS.map((r) => (
              <div key={r.grade} className="py-4 text-center">
                <div className="text-2xl font-bold tabular-nums">{counts[r.grade] ?? 0}</div>
                <div className="flex items-center justify-center gap-1.5 text-sm text-muted">
                  <span className={`size-2 rounded-full ${r.dot}`} />
                  {r.label}
                </div>
              </div>
            ))}
          </div>
          <div className="flex gap-2 p-4">
            {onExit && (
              <button onClick={onExit} className="btn-soft flex-1">
                Done
              </button>
            )}
            <button onClick={onRestart} className="btn-primary flex-1">
              {restartLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  const english = { text: card.englishSentence, keyWord: card.englishWord, lang: "en" };
  const bulgarian = { text: card.bulgarianSentence, keyWord: card.bulgarianWord, lang: "bg" };
  const [front, back] = direction === "en-to-bg" ? [english, bulgarian] : [bulgarian, english];
  const left = waiting.length + again.length + 1;

  return (
    <div className="mx-auto max-w-lg">
      <div className="mb-4 flex items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3">
          {onExit && (
            <button
              onClick={onExit}
              aria-label="Back to sets"
              className="grid size-9 shrink-0 place-items-center rounded-full bg-ink/[0.04] text-lg hover:bg-ink/[0.08]"
            >
              ←
            </button>
          )}
          <h2 className="truncate text-xl font-bold tracking-tight sm:text-2xl">{title}</h2>
        </div>
        <span className="shrink-0 text-sm font-medium text-muted tabular-nums">{left} left</span>
      </div>

      <div className="mb-3 flex items-center justify-between gap-3">
        <span className="text-xs font-medium text-muted">Show me</span>
        <DirectionSwitch value={directionPref} onChange={onDirectionChange} />
      </div>

      <div className="mb-5 h-1.5 overflow-hidden rounded-full bg-ink/[0.06]">
        <div
          className="h-full rounded-full bg-lime-400 transition-all duration-500"
          style={{ width: `${((total - left) / total) * 100}%` }}
        />
      </div>

      <div className="surface p-5 sm:p-6">
        <div className="flex items-center justify-between">
          <span className="chip bg-night text-xs text-lime-300">
            {direction === "en-to-bg" ? "EN → BG" : "BG → EN"}
          </span>
          <span className="chip bg-ink/[0.04] text-xs text-ink-soft">{card.topic}</span>
        </div>

        <div className="flex min-h-44 flex-col items-center justify-center py-8 text-center">
          <Sentence {...front} />
          {!findKeyWord(front.text, front.keyWord) && (
            <p className="mt-3 text-sm text-muted">
              Key word: <span className="font-semibold text-ink">{front.keyWord}</span>
            </p>
          )}
        </div>

        {!revealed ? (
          <button onClick={reveal} className="btn-dark w-full text-lg">
            Show answer
          </button>
        ) : (
          <>
            <div
              aria-live="polite"
              className="flex min-h-36 flex-col items-center justify-center border-t border-ink/10 py-8 text-center"
            >
              <Sentence {...back} />
              <p className="mt-4 text-muted">
                <span className="font-semibold text-ink">{front.keyWord}</span>
                {" = "}
                <span className="font-semibold text-ink">{back.keyWord}</span>
              </p>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {RATINGS.map((r) => (
                <button
                  key={r.grade}
                  onClick={() => rate(r.grade)}
                  className={`flex flex-col items-center rounded-2xl py-2.5 font-semibold transition-all active:scale-[0.97] ${r.button}`}
                >
                  <span className="text-xs font-medium tabular-nums opacity-80">
                    {intervals ? formatInterval(intervals[r.grade]) : "…"}
                  </span>
                  {r.label}
                </button>
              ))}
            </div>
            <p className="mt-3 text-center text-xs text-muted">
              Forgot it? Press Again. Hard means you remembered, but it took effort.
            </p>
          </>
        )}
      </div>

      <p className="mt-3 hidden text-center text-xs text-muted pointer-fine:block">
        {revealed ? "Keys 1–4 rate the card" : "Press Space to show the answer"}
      </p>
    </div>
  );
}
