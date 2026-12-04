/**
 * Central place for replaceable assets & copy.
 * Swap the provisional files listed here when final assets arrive (see ASSET_REQUIREMENTS.md).
 */

export const HERO_AVATAR = {
  // PROVISIONAL: crop of the supplied reference render (Image 1). Needs a full-body, high-res final render.
  src: "/avatar/hero-provisional.webp",
  alt: "The EVOLV avatar — a semi-realistic adult character looking upward in warm light",
};

/** Set to e.g. "/video/evolv-film.mp4" once the official product film exists. */
export const FILM_SRC: string | null = null;
export const FILM_POSTER: string | null = null;

export const ACTIVITIES = [
  { id: "run", label: "Morning run", meta: "5 km · 28 min", xp: 120, stat: "Strength" },
  { id: "read", label: "Read", meta: "30 pages", xp: 60, stat: "Mind" },
  { id: "meal", label: "Balanced lunch", meta: "Logged · 650 kcal", xp: 40, stat: "Health" },
  { id: "deep", label: "Deep work", meta: "90 min focus", xp: 90, stat: "Discipline" },
  { id: "gym", label: "Strength training", meta: "Push day · 60 min", xp: 110, stat: "Strength" },
  { id: "sleep", label: "Sleep", meta: "7 h 50 min", xp: 50, stat: "Recovery" },
] as const;

export const FAQ = [
  {
    q: "What is EVOLV?",
    a: "EVOLV is a personal-growth app currently in development. You create a semi-realistic 3D avatar of yourself, and the real things you do — training, reading, studying, eating well, sleeping, keeping habits — turn into experience points that make your avatar and its world evolve.",
  },
  {
    q: "Is the app available?",
    a: "Not yet. EVOLV is in development and there is no public release date. Joining the waitlist is the best way to hear first when early access opens.",
  },
  {
    q: "Which platforms will it support?",
    a: "iPhone is the first target. Other platforms are being evaluated and will be announced only once confirmed.",
  },
  {
    q: "Will it connect to Apple Health?",
    a: "An Apple Health integration is planned so activity, workouts and sleep can count automatically — only with your explicit permission. It is not available yet.",
  },
  {
    q: "What is the Future Self Coach?",
    a: "A planned AI coach that speaks to you as the person you want to become: it reflects on your day, suggests the next small step and keeps you accountable. It is a motivational tool, not medical, nutritional or psychological advice.",
  },
  {
    q: "How much will it cost?",
    a: "Pricing has not been decided. We will be transparent about it before launch.",
  },
  {
    q: "What happens to my email?",
    a: "We use it only to send EVOLV updates and early-access news. You can ask to be removed at any time.",
  },
];
