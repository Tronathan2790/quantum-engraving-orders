export type ItemVisual = {
  thumbnailUrl: string;
  previewImageUrl: string;
  note: string | null;
};

const BAMBOO = {
  thumbnailUrl: "/blanks/blank-bamboo-board.png",
  previewImageUrl: "/blanks/blank-bamboo-board-flat.png",
  note: null,
};

const COASTER = {
  thumbnailUrl: "/blanks/blank-timber-coaster.png",
  previewImageUrl: "/blanks/blank-timber-coaster.png",
  note: null,
};

const SQUARE_BOARD = {
  thumbnailUrl: "/blanks/blank-bamboo-board-24.png",
  previewImageUrl: "/blanks/blank-bamboo-board-24.png",
  note: null,
};

const ROUND_BOARD = {
  thumbnailUrl: "/blanks/blank-round-board.png",
  previewImageUrl: "/blanks/blank-round-board.png",
  note: null,
};

const VISUALS: Record<string, ItemVisual> = {
  "QE-BB-L": BAMBOO,
  "QE-BB-M": SQUARE_BOARD,
  "QE-BB-R": ROUND_BOARD,
  "QE-BB-SET": {
    thumbnailUrl: "/blanks/blank-board-set.png",
    previewImageUrl: "/blanks/blank-bamboo-board-flat.png",
    note: "Preview shows the large board. The same design is engraved on each board in the set.",
  },
  "QE-WG-1": {
    thumbnailUrl: "/blanks/blank-wine-glass.png",
    previewImageUrl: "/blanks/blank-wine-glass.png",
    note: null,
  },
  "QE-WG-2": {
    thumbnailUrl: "/blanks/blank-wine-glass.png",
    previewImageUrl: "/blanks/blank-wine-glass.png",
    note: "Preview shows one glass. The same design is engraved on each glass.",
  },
  "QE-WG-4": {
    thumbnailUrl: "/blanks/blank-wine-glass.png",
    previewImageUrl: "/blanks/blank-wine-glass.png",
    note: "Preview shows one glass. The same design is engraved on each glass.",
  },
  "QE-WG-6": {
    thumbnailUrl: "/blanks/blank-wine-glass.png",
    previewImageUrl: "/blanks/blank-wine-glass.png",
    note: "Preview shows one glass. The same design is engraved on each glass.",
  },
  "QE-TUM-12": {
    thumbnailUrl: "/blanks/blank-tumbler.png",
    previewImageUrl: "/blanks/blank-tumbler.png",
    note: null,
  },
  "QE-BO-1": {
    thumbnailUrl: "/blanks/blank-bottle-opener.png",
    previewImageUrl: "/blanks/blank-bottle-opener.png",
    note: null,
  },
  "QE-MDF3-C1": COASTER,
  "QE-MDF3-C4": {
    thumbnailUrl: "/blanks/blank-coaster-set.png",
    previewImageUrl: "/blanks/blank-timber-coaster.png",
    note: "Preview shows one coaster. The same design is engraved on each coaster in the set.",
  },
  "QE-MDF3-P": COASTER,
  "QE-MDF6-P": COASTER,
  "QE-PINE-P": COASTER,
  "QE-OAK-P": COASTER,
  byo: {
    thumbnailUrl: "/blanks/blank-byo-upload.png",
    previewImageUrl: "/blanks/blank-byo-upload.png",
    note: null,
  },
};

export function visualForKey(key: string | null | undefined): ItemVisual | null {
  if (!key) return null;
  return VISUALS[key] ?? null;
}
