/**
 * Everything the athletic boosters are likely to want to change year to year
 * lives here. No other file should hard-code prices, dates, or school names.
 */

export const SCHOOL = {
  name: 'Weir High School',
  program: 'Weir High Soccer',
  mascot: 'Red Riders',
  season: '2026 Season',
  contactEmail: 'weirhighsoccer@gmail.com',
  contactName: 'Weir High Soccer Boosters',
  /** Shown on the landing page and the checkout screen. */
  deadline: 'August 24, 2026',
  /**
   * Payment instructions — we collect money off-site. Rendered as a list, one
   * entry per line, with **bold** honoured; a newline inside an entry is kept,
   * which is what lets the mailing address sit as a block under its lead-in.
   */
  paymentInstructions: [
    'Make checks payable to **Weir High Soccer Boosters**.',
    'Deliver in person to **Catrina Cromwell**, or mail to:\n' +
      'Weir High Soccer\n' +
      'c/o Catrina Cromwell\n' +
      '100 Lexington Ct\n' +
      'Weirton, WV 26062',
    'Cash can be paid to **any Booster Officer**.',
  ],
} as const;

/**
 * Non-ad pages that belong in the printed book alongside the sold ad space —
 * covers, rosters, schedules, whatever the boosters lay out separately.
 * `renderProgramPdf` stamps one labelled placeholder page for each of these
 * around the ad sheets, in this order, so the file handed to the printer
 * already has a page to hold — see lib/pdfPlaceholder.ts. Only in the main
 * "Program PDF" download: not the paid-only export, the browser preview, or
 * the individual page downloads, which stay ad sheets only.
 */
export const PROGRAM_PLACEHOLDERS = {
  before: [
    'Front Cover',
    'Roster and Team Photo - Boys',
    'Roster and Team Photo - Girls',
    'Schedules - Both',
    'Coaches - Both',
    'Senior Team Photo and Profiles - Boys',
    'Senior Team Photo and Profiles - Girls',
  ],
  after: ['Corporate Ads', 'Back Cover'],
} as const;

/**
 * Bleed the printer asked for on every side of every printed PDF page — sheets
 * and placeholders alike. The finished trim size (AD_SIZES, 8.5x11 sheets)
 * never changes; a bled page is rendered `2 * BLEED_IN` larger in each
 * dimension, with the trim line marked via each page's TrimBox, so the file
 * still tells a RIP exactly where to cut.
 */
export const BLEED_IN = 0.125;

/** The book's physical page: one full sheet, finished (trim) size. */
export const SHEET_TRIM_IN = { widthIn: 8.5, heightIn: 11 } as const;

/** The book's physical page as actually rendered for print — trim + bleed. */
export const SHEET_BLEED_IN = {
  widthIn: SHEET_TRIM_IN.widthIn + 2 * BLEED_IN,
  heightIn: SHEET_TRIM_IN.heightIn + 2 * BLEED_IN,
} as const;

export type AdSize = 'full' | 'half' | 'quarter';

export const AD_SIZES: Record<
  AdSize,
  {
    id: AdSize;
    label: string;
    /** Finished trim size in inches. */
    widthIn: number;
    heightIn: number;
    maxPhotos: number;
    priceCents: number;
    blurb: string;
  }
> = {
  full: {
    id: 'full',
    label: 'Full Page',
    widthIn: 8.5,
    heightIn: 11,
    maxPhotos: 3,
    priceCents: 10000,
    blurb: 'The whole page. Up to 3 photos and plenty of room for a long message.',
  },
  half: {
    id: 'half',
    label: 'Half Page',
    widthIn: 8.5,
    heightIn: 5.5,
    maxPhotos: 2,
    priceCents: 5000,
    blurb: 'Landscape half page. Up to 2 photos.',
  },
  quarter: {
    id: 'quarter',
    label: 'Quarter Page',
    widthIn: 4.25,
    heightIn: 5.5,
    maxPhotos: 1,
    priceCents: 3000,
    blurb: 'A single photo and a short message. Our most popular option.',
  },
};

export const AD_SIZE_ORDER: AdSize[] = ['full', 'half', 'quarter'];

/**
 * Ceiling on a hand-entered price. Not a price — a sanity bound, so a slipped
 * decimal in the admin screen cannot turn a $50 half page into $5,000 of
 * "payment due". Raise it if a sponsor ever genuinely pays more.
 */
export const MAX_AD_PRICE_CENTS = 100_000;

/**
 * How many photos one account may keep in its library. Photos are uploaded
 * once and then placed into any number of ads, so this is a per-person cap on
 * stored images, not on ads.
 */
export const MAX_LIBRARY_PHOTOS = 100;

/**
 * How far a photo may be zoomed inside its slot. 1 is "fill the slot exactly";
 * anything below that would expose the frame, so it is the hard floor.
 *
 * Zooming spends resolution — at 2x only half the source pixels cover the same
 * printed inch — so `photoQuality` divides effective DPI by the zoom.
 */
export const MIN_PHOTO_ZOOM = 1;
export const MAX_PHOTO_ZOOM = 4;

/**
 * Manual nudge on the message and "from" type size, on top of the automatic
 * fitting. 1 is whatever the fitter chose.
 *
 * It is a *request*, not an override: the fitter still refuses to overflow the
 * box, so asking for more than fits simply gets you the largest that does.
 */
export const MIN_TEXT_SCALE = 0.7;
export const MAX_TEXT_SCALE = 1.4;
export const TEXT_SCALE_STEP = 0.05;

/** Print resolution the printer wants. Drives every "photo too small" warning. */
export const PRINT_DPI = 300;

/** Screen CSS pixels per inch. 1in = 96px is the CSS spec; do not change. */
export const CSS_DPI = 96;

/**
 * Scale factor headless Chrome uses so an 8.5x11 page at 96dpi comes out as a
 * 2550x3300 pixel image.
 */
export const PRINT_SCALE = PRINT_DPI / CSS_DPI; // 3.125

export const TEAMS = [
  { id: 'boys', label: "Boys' Soccer" },
  { id: 'girls', label: "Girls' Soccer" },
  { id: 'both', label: 'Both Teams / General Supporter' },
] as const;

export type TeamId = (typeof TEAMS)[number]['id'];

export const AD_STATUS = {
  draft: { id: 'draft', label: 'Draft', tone: 'muted' },
  submitted: { id: 'submitted', label: 'Payment Due', tone: 'warn' },
  paid: { id: 'paid', label: 'Paid', tone: 'ok' },
  cancelled: { id: 'cancelled', label: 'Cancelled', tone: 'bad' },
} as const;

export type AdStatus = keyof typeof AD_STATUS;

export function formatMoney(cents: number): string {
  return `$${(cents / 100).toFixed(2).replace(/\.00$/, '')}`;
}

/**
 * Text a new ad starts with, so the live preview shows a real, laid-out ad
 * from the first second instead of an empty frame.
 *
 * Because these are stored values rather than greyed-out hints, an untouched
 * ad would otherwise pass the "is it filled in?" check and go to print reading
 * "Lorem ipsum". `validateForSubmit` compares against them and refuses — see
 * the note there about which fields are treated as placeholders.
 */
export const DEFAULT_AD_TEXT = {
  playerName: 'Player Name',
  message:
    'Lorem ipsum dolor sit amet, consectetur adipiscing elit. Suspendisse faucibus eget lorem sed tincidunt. Curabitur id libero sit amet magna lobortis gravida.',
  attribution: '- All of us at work',
} as const;

/** Limits on the text a parent can actually see — markup is not counted. */
export const TEXT_LIMITS = {
  playerName: 60,
  message: 600,
  attribution: 90,
} as const;

/**
 * What the column will hold. Bold/italic/underline markers are stored inline,
 * so the stored string is longer than the visible one. Generous headroom here
 * means formatting never quietly eats into a parent's character budget.
 */
export const STORAGE_LIMITS = {
  playerName: TEXT_LIMITS.playerName * 2 + 20,
  message: TEXT_LIMITS.message * 2 + 40,
  attribution: TEXT_LIMITS.attribution * 2 + 20,
} as const;
