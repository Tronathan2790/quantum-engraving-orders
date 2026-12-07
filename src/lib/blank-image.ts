export type CachedBlank<T> = {
  key: string;
  src: string;
  image: T;
};

export type BlankLoadResult<T> = {
  applied: boolean;
  image: CachedBlank<T> | null;
};

export type BlankImageSession<T> = {
  readonly selectedKey: string;
  peek(key: string): CachedBlank<T> | null;
  begin(key: string): number;
  isCurrent(token: number, key: string): boolean;
  remember(key: string, src: string, image: T): void;
  load(
    token: number,
    key: string,
    src: string,
    fetchImage: (src: string) => Promise<T>,
  ): Promise<BlankLoadResult<T>>;
};

/** Scope (draft or tray line) plus the piece, so one line cannot reuse another's slot. */
export function blankSelectionKey(scope: string, pieceKey: string): string {
  return `${scope}:${pieceKey}`;
}

/**
 * Image to draw for the current selection.
 * A frame committed for a different key is ignored, even if it arrived later.
 */
export function displayedBlank<T>(
  session: { peek(key: string): CachedBlank<T> | null },
  selectionKey: string,
  frame: { key: string; image: T | null } | null,
): T | null {
  const cached = session.peek(selectionKey);
  if (cached) return cached.image;
  if (frame?.key === selectionKey) return frame.image;
  return null;
}

/**
 * Tracks which blank is selected and which decoded image belongs to it.
 * An earlier load resolving after a newer selection is cached for its own key
 * and is not applied to the screen.
 */
export function createBlankImageSession<T>(): BlankImageSession<T> {
  let generation = 0;
  let selectedKey = "";
  const cache = new Map<string, CachedBlank<T>>();
  const pendingBySrc = new Map<string, Promise<T>>();

  function isCurrent(token: number, key: string): boolean {
    return token === generation && selectedKey === key;
  }

  return {
    get selectedKey() {
      return selectedKey;
    },
    peek(key) {
      return cache.get(key) ?? null;
    },
    begin(key) {
      selectedKey = key;
      generation += 1;
      return generation;
    },
    isCurrent,
    remember(key, src, image) {
      cache.set(key, { key, src, image });
    },
    async load(token, key, src, fetchImage) {
      const cached = cache.get(key);
      if (cached && cached.src === src) {
        const applied = isCurrent(token, key);
        return { applied, image: applied ? cached : null };
      }
      let job = pendingBySrc.get(src);
      if (!job) {
        job = fetchImage(src).then(
          (image) => image,
          (error: unknown) => {
            pendingBySrc.delete(src);
            throw error;
          },
        );
        pendingBySrc.set(src, job);
      }
      try {
        const image = await job;
        const stored = { key, src, image };
        cache.set(key, stored);
        const applied = isCurrent(token, key);
        return { applied, image: applied ? stored : null };
      } catch {
        return { applied: false, image: null };
      }
    },
  };
}

/** Decode a blank URL. Callers must drop the result when the selection token is stale. */
export function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(image);
    };
    const fail = () => {
      if (settled) return;
      settled = true;
      reject(new Error("blank image failed"));
    };
    image.onload = () => {
      const decode = image.decode;
      if (typeof decode === "function") {
        void decode.call(image).then(finish).catch(finish);
        return;
      }
      finish();
    };
    image.onerror = fail;
    image.src = src;
    if (image.complete && image.naturalWidth > 0) finish();
  });
}
