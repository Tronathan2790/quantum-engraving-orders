export const ARTWORK_MAX_EDGE = 2000;
/** Stay under the platform's 4.5 MB request body. */
export const ORDER_JSON_LIMIT = 4_200_000;
export const ARTWORK_STILL_TOO_LARGE = "That image is still too large after resizing. Use a smaller photo.";
export const ARTWORK_SEND_TOO_LARGE = "That artwork is too large to send. Use a smaller image.";

export function scaledEdge(
  width: number,
  height: number,
  maxEdge = ARTWORK_MAX_EDGE,
): { width: number; height: number } {
  const longest = Math.max(width, height, 1);
  if (longest <= maxEdge) {
    return { width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/** Photos become JPEG. PNG, WebP, and GIF stay PNG so transparency survives. */
export function artworkOutputType(fileType: string): "image/png" | "image/jpeg" {
  return fileType === "image/jpeg" ? "image/jpeg" : "image/png";
}

export function orderBodyTooLarge(json: string): boolean {
  return json.length > ORDER_JSON_LIMIT;
}

/**
 * One copy of each file, referenced by SHA-256 from every line.
 * A 3 MB upload used on three lines is stored once.
 */
export function packSharedArtwork(
  lines: Array<{ uploads: Array<{ artworkHash: string }> }>,
  files: Record<string, string>,
): { artwork: Record<string, string>; items: Array<{ uploads: Array<{ artworkHash: string }> }> } {
  const artwork: Record<string, string> = {};
  for (const line of lines) {
    for (const upload of line.uploads) {
      const data = files[upload.artworkHash];
      if (data && !artwork[upload.artworkHash]) artwork[upload.artworkHash] = data;
    }
  }
  return {
    artwork,
    items: lines.map((line) => ({
      uploads: line.uploads.map((upload) => ({ artworkHash: upload.artworkHash })),
    })),
  };
}

/** Pull per-line artwork maps up to one order-level map and drop the legacy duplicate field. */
export function mergeArtworkPayloads(payloads: Array<Record<string, unknown>>): Record<string, unknown> {
  const artwork: Record<string, string> = {};
  const items = payloads.map((payload) => {
    const next = { ...payload };
    const local = next.artwork;
    if (local && typeof local === "object") {
      for (const [hash, data] of Object.entries(local as Record<string, string>)) {
        if (typeof data === "string" && !artwork[hash]) artwork[hash] = data;
      }
      delete next.artwork;
    }
    delete next.engravingArtwork;
    return next;
  });
  const body: Record<string, unknown> = items.length === 1 ? { ...items[0] } : { ...items[0], items };
  if (Object.keys(artwork).length > 0) body.artwork = artwork;
  return body;
}

export async function downscaleArtwork(file: File): Promise<{ dataUrl: string; hash: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const size = scaledEdge(bitmap.width, bitmap.height);
    const canvas = document.createElement("canvas");
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("That image could not be read.");
    const type = artworkOutputType(file.type);
    if (type === "image/jpeg") {
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, size.width, size.height);
    }
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const dataUrl = type === "image/jpeg" ? canvas.toDataURL("image/jpeg", 0.9) : canvas.toDataURL("image/png");
    if (dataUrl.length > 3_500_000) throw new Error(ARTWORK_STILL_TOO_LARGE);
    const hash = await sha256DataUrl(dataUrl);
    if (!hash) throw new Error("That image could not be read.");
    return { dataUrl, hash };
  } finally {
    bitmap.close?.();
  }
}

async function sha256DataUrl(dataUrl: string): Promise<string | null> {
  const match = /^data:image\/(?:png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl.trim());
  if (!match || !globalThis.crypto?.subtle) return null;
  const binary = atob(match[1]);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
