export type EtchMode = "frosted-glass" | "char-wood" | "silver-reveal" | "leather" | "acrylic" | "other";

export type Blank = {
  sku: string;
  name: string;
  detail: string;
  priceCents: number | null;
  faceWidthMm: number;
  faceHeightMm: number;
  safeWidthMm: number;
  safeHeightMm: number;
  etch: EtchMode;
  /** A round face: layers must also fit inside the face circle (designer-v2 spec). */
  shape?: "round";
};

/** Launch blanks. priceCents null means the job is quoted after review. */
export const BLANKS: readonly Blank[] = [
  {
    sku: "QE-WG-1",
    name: "Wine Glass",
    detail: "Halo 300 ml",
    priceCents: 1900,
    faceWidthMm: 100,
    faceHeightMm: 100,
    safeWidthMm: 60,
    safeHeightMm: 60,
    etch: "frosted-glass",
  },
  {
    sku: "QE-BB-L",
    name: "Bamboo Board",
    detail: "44 x 28 cm large",
    priceCents: 4900,
    faceWidthMm: 440,
    faceHeightMm: 280,
    safeWidthMm: 180,
    safeHeightMm: 120,
    etch: "char-wood",
  },
  {
    sku: "QE-TUM-12",
    name: "Insulated Tumbler",
    detail: "Marquee 1.2 L",
    priceCents: 4900,
    faceWidthMm: 120,
    faceHeightMm: 180,
    safeWidthMm: 75,
    safeHeightMm: 110,
    etch: "silver-reveal",
  },
  {
    sku: "QE-BO-1",
    name: "Bottle Opener",
    detail: "Wood & steel",
    priceCents: null,
    faceWidthMm: 140,
    faceHeightMm: 40,
    safeWidthMm: 65,
    safeHeightMm: 18,
    etch: "char-wood",
  },
  {
    sku: "QE-MDF3-C1",
    name: "Timber Coaster",
    detail: "100 x 100 mm",
    priceCents: 1500,
    faceWidthMm: 100,
    faceHeightMm: 100,
    safeWidthMm: 78,
    safeHeightMm: 78,
    etch: "char-wood",
  },
  {
    sku: "QE-BB-M",
    name: "Bamboo Board",
    detail: "24 x 24 cm",
    priceCents: 3900,
    faceWidthMm: 240,
    faceHeightMm: 240,
    safeWidthMm: 160,
    safeHeightMm: 160,
    etch: "char-wood",
  },
  {
    sku: "QE-BB-R",
    name: "Round Board",
    detail: "20 cm round",
    priceCents: 2900,
    faceWidthMm: 200,
    faceHeightMm: 200,
    safeWidthMm: 140,
    safeHeightMm: 140,
    etch: "char-wood",
    shape: "round",
  },
  {
    sku: "QE-MDF3-P",
    name: "MDF Plaque",
    detail: "200 x 150 mm, 3 mm",
    priceCents: 2400,
    faceWidthMm: 200,
    faceHeightMm: 150,
    safeWidthMm: 160,
    safeHeightMm: 110,
    etch: "char-wood",
  },
  {
    sku: "QE-MDF6-P",
    name: "MDF Plaque",
    detail: "200 x 150 mm, 6 mm",
    priceCents: 2900,
    faceWidthMm: 200,
    faceHeightMm: 150,
    safeWidthMm: 160,
    safeHeightMm: 110,
    etch: "char-wood",
  },
  {
    sku: "QE-PINE-P",
    name: "Pine Plaque",
    detail: "200 x 150 mm",
    priceCents: 2400,
    faceWidthMm: 200,
    faceHeightMm: 150,
    safeWidthMm: 160,
    safeHeightMm: 110,
    etch: "char-wood",
  },
  {
    sku: "QE-OAK-P",
    name: "Oak Plaque",
    detail: "200 x 150 mm",
    priceCents: 3500,
    faceWidthMm: 200,
    faceHeightMm: 150,
    safeWidthMm: 160,
    safeHeightMm: 110,
    etch: "char-wood",
  },
];

export function blankBySku(sku: string): Blank | undefined {
  return BLANKS.find((blank) => blank.sku === sku);
}

export type EngravingFont = {
  id: string;
  label: string;
  family: string;
  group: string;
};

export const FONT_GROUPS: readonly { id: string; label: string; fonts: readonly EngravingFont[] }[] = [
  {
    id: "scripts",
    label: "Scripts & Calligraphy",
    fonts: [
      { id: "great-vibes", label: "Elegant Calligraphy", family: "Great Vibes", group: "Scripts & Calligraphy" },
      { id: "pinyon", label: "Wedding Script", family: "Pinyon Script", group: "Scripts & Calligraphy" },
      { id: "dancing", label: "Brushed Handwritten", family: "Dancing Script", group: "Scripts & Calligraphy" },
    ],
  },
  {
    id: "heritage",
    label: "Heritage & Monogram",
    fonts: [
      { id: "cinzel-decorative", label: "Vintage Serif", family: "Cinzel Decorative", group: "Heritage & Monogram" },
      { id: "unifraktur", label: "Heritage Blackletter", family: "UnifrakturMaguntia", group: "Heritage & Monogram" },
      { id: "cinzel", label: "Engraved Monogram", family: "Cinzel", group: "Heritage & Monogram" },
    ],
  },
  {
    id: "classic",
    label: "Classic",
    fonts: [
      { id: "cormorant", label: "Classic Serif", family: "Cormorant Garamond", group: "Classic" },
    ],
  },
  {
    id: "modern",
    label: "Bold & Modern",
    fonts: [
      { id: "rye", label: "Bold Slab Retro", family: "Rye", group: "Bold & Modern" },
      { id: "oswald", label: "Bold Condensed Block", family: "Oswald", group: "Bold & Modern" },
      { id: "outfit", label: "Clean Modern Sans", family: "Outfit", group: "Bold & Modern" },
      { id: "jetbrains", label: "Technical Mono", family: "JetBrains Mono", group: "Bold & Modern" },
    ],
  },
];

const FONT_INDEX = new Map(FONT_GROUPS.flatMap((group) => group.fonts.map((font) => [font.id, font])));

export function fontById(id: string): EngravingFont | undefined {
  return FONT_INDEX.get(id);
}

export type Motif = {
  id: string;
  label: string;
  category: string;
};

export const MOTIF_CATEGORIES: readonly { id: string; label: string; motifs: readonly Motif[] }[] = [
  {
    id: "wedding",
    label: "Wedding and Love",
    motifs: [
      { id: "wedding-rings", label: "Wedding Rings", category: "Wedding and Love" },
      { id: "hearts", label: "Hearts", category: "Wedding and Love" },
      { id: "botanical-wreath", label: "Botanical Wreath", category: "Wedding and Love" },
      { id: "floral-border", label: "Floral Border", category: "Wedding and Love" },
    ],
  },
  {
    id: "aussie",
    label: "Aussie and Outdoors",
    motifs: [
      { id: "eucalyptus", label: "Eucalyptus", category: "Aussie and Outdoors" },
      { id: "camping", label: "Camping", category: "Aussie and Outdoors" },
      { id: "4wd", label: "4WD Outback", category: "Aussie and Outdoors" },
      { id: "fishing", label: "Fishing", category: "Aussie and Outdoors" },
      { id: "murray-river", label: "Murray River", category: "Aussie and Outdoors" },
    ],
  },
  {
    id: "drinks",
    label: "Drinks and Celebrations",
    motifs: [
      { id: "wine-glasses", label: "Wine Glasses", category: "Drinks and Celebrations" },
      { id: "birthday-cake", label: "Birthday Cake", category: "Drinks and Celebrations" },
    ],
  },
  {
    id: "personal",
    label: "Pets and Personal",
    motifs: [
      { id: "paw", label: "Paw Print", category: "Pets and Personal" },
      { id: "monogram", label: "Monogram Crest", category: "Pets and Personal" },
    ],
  },
  {
    id: "tradie",
    label: "Tradie and Work",
    motifs: [
      { id: "crossed-tools", label: "Crossed Tools", category: "Tradie and Work" },
    ],
  },
];

export const CUSTOM_MOTIF: Motif = {
  id: "custom",
  label: "Custom logo",
  category: "Upload",
};

const MOTIF_INDEX = new Map(
  [...MOTIF_CATEGORIES.flatMap((category) => category.motifs), CUSTOM_MOTIF].map((motif) => [motif.id, motif]),
);

export function motifById(id: string): Motif | undefined {
  return MOTIF_INDEX.get(id);
}

export function monogramLetter(text: string): string {
  const match = /[A-Za-z0-9]/.exec(text);
  return match ? match[0].toUpperCase() : "A";
}
