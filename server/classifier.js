// Offline topic classifier tuned for games-media PR inboxes.
// Each topic has weighted phrases; subject matches count double.

export const CATEGORIES = [
  { id: 'review', label: 'Review Code / Key' },
  { id: 'demo', label: 'Game Demo / Playtest' },
  { id: 'press', label: 'Press Release / News' },
  { id: 'event', label: 'Event / Interview Invite' },
  { id: 'request', label: 'Coverage Request' },
  { id: 'newsletter', label: 'Newsletter' },
  { id: 'sale', label: 'Sale / Promo' },
  { id: 'other', label: 'Other' },
];

const RULES = {
  review: {
    'review code': 5, 'review key': 5, 'review copy': 5, 'review build': 4, 'steam key': 4, 'key for review': 5,
    'code for review': 5, 'press key': 4, 'press code': 4, redeem: 2, 'redemption code': 3, 'your key': 3, 'your code': 3,
    embargo: 2.5, 'review embargo': 4, keymailer: 3, 'playstation code': 3, 'xbox code': 3, 'nintendo code': 3,
    'eshop code': 3, 'psn code': 3, review: 1, 'early access key': 3, 'here is your': 1.5,
  },
  demo: {
    demo: 4, playtest: 4, 'play test': 3, 'closed beta': 3.5, 'open beta': 3.5, 'beta access': 3.5, 'preview build': 3.5,
    'hands-on': 2.5, 'hands on': 2, 'steam next fest': 4, 'next fest': 3.5, 'try it now': 2, 'free to try': 2,
    prologue: 2, alpha: 1.5,
  },
  press: {
    'press release': 5, 'for immediate release': 5, announces: 3, announced: 2.5, announcement: 3, reveal: 2, revealed: 2,
    trailer: 2.5, 'out now': 3, 'release date': 3, launches: 3, launching: 2.5, 'available now': 3, 'coming to': 2,
    'press kit': 2, presskit: 2, news: 1.5, update: 1, dlc: 2, patch: 1.5, season: 1, wishlist: 1.5, 'pre-order': 2,
    preorder: 2, 'media contact': 2,
  },
  event: {
    invite: 3, invitation: 3.5, rsvp: 4, event: 2, interview: 3.5, appointment: 3, meeting: 2, gamescom: 3,
    'summer game fest': 3, egx: 3, pax: 2.5, showcase: 2, 'preview event': 4, livestream: 1.5, 'schedule a': 2.5,
    'book a slot': 3.5, calendly: 3, 'q&a': 2,
  },
  request: {
    'would you be interested': 4, 'interested in covering': 5, coverage: 3, 'feature our': 3, 'write about': 3,
    'cover our': 4, 'check out our game': 3, 'indie developer': 2.5, 'solo developer': 3, 'small team': 2,
    'would love for you': 3, 'love to hear your thoughts': 3, request: 1.5, collaboration: 2.5, sponsored: 2, partnership: 2.5,
  },
  newsletter: {
    newsletter: 5, unsubscribe: 1.5, weekly: 2, monthly: 2, digest: 3.5, roundup: 2.5, 'round-up': 2.5,
    'this week in': 3, 'view in browser': 2, 'view this email in your browser': 2.5, 'manage preferences': 1.5,
  },
  sale: {
    '% off': 4, sale: 2.5, discount: 3, deal: 2, deals: 2, 'save up to': 4, 'limited time': 2.5, coupon: 3,
    'promo code': 3, 'black friday': 4, 'cyber monday': 4, 'free weekend': 3, bundle: 1.5,
  },
};

function count(hay, needle) {
  let n = 0, i = 0;
  while ((i = hay.indexOf(needle, i)) !== -1) { n++; i += needle.length; }
  return n;
}

export function classify({ subject = '', body = '', from = '' }) {
  const s = subject.toLowerCase();
  const b = body.slice(0, 20000).toLowerCase();
  const f = from.toLowerCase();
  const scores = {};
  for (const [cat, phrases] of Object.entries(RULES)) {
    let score = 0;
    for (const [p, w] of Object.entries(phrases)) {
      if (s.includes(p)) score += w * 2;
      const hits = count(b, p);
      if (hits > 0) score += w * (1 + Math.min(hits - 1, 3) * 0.25);
    }
    scores[cat] = score;
  }
  if (/newsletter|news@|noreply|no-reply/.test(f)) scores.newsletter += 2;
  if (/\bpr@|press@|media@|\bpr\./.test(f)) scores.press += 2;
  if (/keymailer|woovit|lurkit|terminals\.io/.test(f)) scores.review += 4;

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const [best, bestScore] = sorted[0];
  if (bestScore < 3) return { category: 'other', confidence: 0.2 };
  const second = sorted[1]?.[1] ?? 0;
  return { category: best, confidence: Math.min(0.98, Math.max(0.3, bestScore / (bestScore + second + 2))) };
}
