import { seededRandom } from "./random";

// Each scene deals its days from two decks: a layout that shapes the land,
// and a feature that catches the eye on it. Any layout must look good with
// any feature. A scene without decks keeps one template.
//
// `alike` pairs layouts that look similar at a glance, so they are never
// dealt on neighbouring days.
type Decks = { plans: readonly string[]; features: readonly string[]; alike: readonly (readonly [string, string])[] };
/** @public Read by scripts/check-scenes.ts through Vite, which knip cannot trace. */
export const decks: Record<string, Decks> = {
  island: {
    plans: ["maupiti", "peak", "twin", "scatter"],
    features: ["quiet", "hamlet", "lighthouse", "regatta"],
    alike: [],
  },
  cliff: {
    plans: ["headland", "cove", "arch", "needles", "sisters"],
    features: ["quiet", "windmill", "hamlet", "pasture", "fleet"],
    alike: [],
  },
  desert: {
    plans: ["mesas", "buttes", "canyon", "dunes"],
    features: ["quiet", "pueblo", "paddocks", "grove"],
    alike: [],
  },
  crescent: {
    plans: ["bay", "caldera", "atoll", "broken", "hook"],
    features: ["quiet", "lighthouse", "hamlet", "regatta", "stacks"],
    alike: [["bay", "broken"]],
  },
  antarctic: {
    plans: ["glacier", "fjord", "shelf", "bergs", "peak", "pack", "isles"],
    features: ["ship", "yacht", "hut", "camp", "rookery"],
    alike: [["glacier", "fjord"]],
  },
  christmas: {
    plans: ["dell", "lake", "river", "peak", "clearing", "fell"],
    features: ["quiet", "market", "village", "farm", "woodyard"],
    alike: [
      ["dell", "clearing"],
      ["peak", "fell"],
    ],
  },
};

export type Cards = { plan: string; feature: string };

// The cards a seed names, so a seed alone recreates its landscape.
export function cardsFor(scene: string, seed: number): Cards | undefined {
  const deck = decks[scene];
  if (!deck) return;
  const random = seededRandom(seed ^ 0x2545f491);
  function pick(cards: readonly string[]) {
    return cards[Math.floor(random() * cards.length)];
  }
  return { plan: pick(deck.plans), feature: pick(deck.features) };
}

function lookAlike({ alike }: Decks, a: string, b: string): boolean {
  return a === b || alike.some(pair => pair.includes(a) && pair.includes(b));
}

// Deal a card for every day up to and including `day`, from a deck shuffled
// afresh each time it runs out. `fits` says whether the last card of a run
// may follow the ones before it. A small deck can shuffle into a corner that
// no order fits, so `fits` hears how many shuffles have failed and can relax.
function deal(
  cards: readonly string[],
  day: number,
  salt: number,
  fits: (run: string[], failures: number) => boolean,
): string[] {
  const random = seededRandom(salt);
  const run: string[] = [];
  let failures = 0;
  while (run.length <= day) {
    const deck = [...cards];
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    // Shuffle again when a card does not fit.
    const start = run.length;
    if (deck.every(card => run.push(card) && fits(run, failures))) failures = 0;
    else {
      run.length = start;
      failures++;
    }
  }
  return run.slice(0, day + 1);
}

const firstDay = Date.UTC(2026, 0, 1) / 86_400_000;
// The days before the same layout and feature may meet again.
const combinationRest = 10;

// The cards dealt to a scene on a date, in the date's own time zone.
// Neighbouring days never look alike, a card rests for at least two days
// before it returns, and a whole combination rests for longer where the deck
// allows.
function dealtCards(scene: string, date: Date): Cards | undefined {
  const deck = decks[scene];
  if (!deck) return;
  const day = Math.abs(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000 - firstDay);
  function rested(run: string[]) {
    return !run.slice(-3, -1).includes(run[run.length - 1]);
  }
  // Deal whole decks of layouts past the day, as the features look ahead.
  const plans = deal(
    deck.plans,
    day + deck.features.length,
    1,
    run => rested(run) && (run.length < 2 || !lookAlike(deck, run[run.length - 1], run[run.length - 2])),
  );
  const features = deal(deck.features, day, 2, (run, failures) => {
    const last = run.length - 1;
    if (!rested(run)) return false;
    const rest = combinationRest - Math.floor(failures / 200);
    for (let i = Math.max(0, last - rest); i < last; i++)
      if (run[i] === run[last] && plans[i] === plans[last]) return false;
    return true;
  });
  return { plan: plans[day], feature: features[day] };
}

// The first seed after `base` that names the cards dealt on a date, or
// `base` itself for a scene without decks.
export function dealtSeed(scene: string, date: Date, base: number): number {
  const wanted = dealtCards(scene, date);
  if (!wanted) return base;
  const random = seededRandom(base);
  for (;;) {
    const seed = Math.floor(random() * 2 ** 32);
    const cards = cardsFor(scene, seed)!;
    if (cards.plan === wanted.plan && cards.feature === wanted.feature) return seed;
  }
}

// A fresh seed whose layout does not look like the current one's, with a
// different feature.
export function unlikeSeed(scene: string, current: number, next: () => number): number {
  const old = cardsFor(scene, current);
  for (;;) {
    const seed = next();
    const cards = cardsFor(scene, seed);
    if (!old || !cards || (!lookAlike(decks[scene], cards.plan, old.plan) && cards.feature !== old.feature))
      return seed;
  }
}
