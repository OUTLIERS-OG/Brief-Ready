export type Topic = { slot: string; label: string; test: RegExp };

export const FEATURES: Topic[] = [
  { slot: 'website', label: 'Website', test: /\b(web ?site|web ?page|web app|landing page|portfolio site|site)\b/i },
  { slot: 'mobile_app', label: 'Mobile app', test: /\b(mobile app|android app|ios app|android|iphone app)\b/i },
  { slot: 'ios', label: 'iOS version', test: /\bios\b/i },
  { slot: 'ordering', label: 'Customer ordering', test: /\b(orders?|ordering|online (store|shop)|e-?commerce|sell online|buy online|purchas\w+)\b/i },
  { slot: 'booking', label: 'Booking or appointments', test: /\b(book(ing)?s?\b(?! of)|appointments?|reservations?)/i },
  { slot: 'payment', label: 'Online payment', test: /\b(online payments?|payment gateway|payment features?|payments?|pay online|upi|card payments?)\b/i },
  { slot: 'login', label: 'User login or registration', test: /\b(log ?in|sign ?in|registration|register|user accounts?)\b/i },
  { slot: 'dashboard', label: 'Dashboard or admin panel', test: /\b(dashboard|admin (panel|area))\b/i },
  { slot: 'portal', label: 'Portal', test: /\bportal\b/i },
  { slot: 'contact', label: 'Contact or enquiry form', test: /\b(contact form|enquiry form|inquiry form|(send|submit) an? (enquiry|inquiry))\b/i },
  { slot: 'whatsapp', label: 'WhatsApp contact', test: /\bwhats ?app\b/i },
  { slot: 'blog', label: 'Blog', test: /\bblog\b/i },
  { slot: 'chat', label: 'Live chat or chatbot', test: /\b(live chat|chat ?bot)\b/i },
  { slot: 'catalogue', label: 'Product catalogue', test: /\b(catalog(ue)?|product list(ing)?)\b/i },
  { slot: 'gallery', label: 'Photo gallery', test: /\bgallery\b/i },
  { slot: 'newsletter', label: 'Newsletter signup', test: /\bnewsletter\b/i },
  { slot: 'logo', label: 'Logo design', test: /\blogo\b/i },
  { slot: 'seo', label: 'Search engine optimisation', test: /\bseo\b/i },
  { slot: 'leave', label: 'Leave requests', test: /\bleave requests?\b/i },
  { slot: 'tracking', label: 'Delivery or order tracking', test: /\b((delivery|order) tracking|track(ing)? (orders?|deliver\w+))\b/i },
  { slot: 'reports', label: 'Reports', test: /\breports?\b/i },
  { slot: 'languages', label: 'Multiple languages', test: /\b(hindi|marathi|bilingual|multi-?lingual)\b/i }
];

export const VAGUE: Topic[] = [
  { slot: 'design', label: 'Design direction', test: /\b(modern|simple|clean|attractive|beautiful|professional|nice|good[- ]looking)\b/i },
  { slot: 'performance', label: 'Speed: page loading or delivery date?', test: /\bfast\b/i },
  { slot: 'security', label: 'Security requirements', test: /\bsecure\b/i },
  { slot: 'usability', label: 'Usability expectations', test: /\b(easy|user[- ]friendly)\b/i },
  { slot: 'features', label: 'Feature level', test: /\b(premium|enterprise|advanced)\b/i },
  { slot: 'budget', label: 'Budget', test: /\b(affordable|cheap(er)?|low[- ]cost|budget[- ]friendly)\b/i },
  { slot: 'reference', label: 'Reference product: which parts?', test: /\bsomething like\b|\blike our existing\b/i }
];

export const HEDGE = /\b(maybe|might|may(?=\s+[a-z])|probably|possibly|perhaps|later|someday|if possible|if we have time|not sure|thinking about|phase (two|2)|could (you|we) (also )?add|would be nice|prefer(red|s)?|preference|optional|not mandatory|not required|nice to have|ideally|eventually)\b/i;

/** Applies a hedge to the next topic mention, or the nearest preceding one for a postposed hedge. */
export function isHedgedMention(text: string, mentionIndex: number, topicTests: RegExp[] = FEATURES.map(topic => topic.test)): boolean {
  const hedgePattern = new RegExp(HEDGE.source, `${HEDGE.flags}g`);
  const mentions = topicTests.flatMap(topic => {
    const flags = `${topic.flags.replace(/[gy]/g, '')}g`;
    return [...text.matchAll(new RegExp(topic.source, flags))].map(match => ({ index: match.index ?? 0, end: (match.index ?? 0) + match[0].length }));
  }).sort((a, b) => a.index - b.index);

  return [...text.matchAll(hedgePattern)].some(hedge => {
    const start = hedge.index ?? 0;
    const end = start + hedge[0].length;
    const before = mentions.filter(mention => mention.end <= start).at(-1);
    const after = mentions.find(mention => mention.index >= end);
    const target = after ?? before;
    return target?.index === mentionIndex;
  });
}

export const EXACT_DATE = /\b(\d{1,2}(st|nd|rd|th)?\s+(of\s+)?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*(\s+\d{4})?|(january|february|march|april|may|june|july|august|september|october|november|december)\s+\d{1,2}(st|nd|rd|th)?|\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|in \d+ (days?|weeks?|months?))\b/i;
export const VAGUE_DATE = /\b(quickly|quick|soon|asap|as soon as possible|urgent(ly)?|before the [a-z]+|next (week|month))\b/i;
export const MONEY = /(₹|\$|\brs\.?|\binr\b|\busd\b)\s?\d[\d,]*(\.\d+)?\s?(k|lakh)?|\b\d[\d,]*\s?(rupees|dollars|lakh)\b/i;
export const CONTENT_OWNER = /\b((i|we)('ll| will| can)? (provide|supply|send|share|give)|you (will )?(write|create) the (content|text))\b/i;
export const AUDIENCE = /\b(for (our |my |new |existing |potential )?(students|patients|employees|members|customers|clients|managers|sales managers|visitors|families|staff|users)|(students|patients|employees|members|sales managers) (should|can|will)\b|(new |existing |potential )(customers|clients) ((?:(?:should(?: be able to)?|can|will) )?(use|visit|buy|book|order))\b)\b/i;
export const BOOKING_METHOD = /\b(online (booking|appointments?|scheduling)|book(ing)? online|call(ing)? to book|phone (to )?book|whats ?app (to )?book|walk[- ]?in appointments?)\b/i;
