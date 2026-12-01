import { getDb } from "@/lib/db";
import { pngDataUrlBytes } from "@/lib/design-geometry";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function normalizePreviewToken(raw: string): string | null {
  let value = raw.trim().toLowerCase();
  if (value.endsWith(".png")) value = value.slice(0, -".png".length);
  if (!/^[a-f0-9]{64}$/.test(value)) return null;
  return value;
}

export function decodePngDataUrl(dataUrl: string): Buffer | null {
  if (pngDataUrlBytes(dataUrl) == null) return null;
  const encoded = dataUrl.slice("data:image/png;base64,".length);
  const bytes = Buffer.from(encoded, "base64");
  if (bytes.length < PNG_SIGNATURE.length || !bytes.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    return null;
  }
  return bytes;
}

export async function readPreviewPng(token: string): Promise<Buffer | null> {
  const db = await getDb();
  const row = await db.get<{ design_preview_png: string | null }>(
    "SELECT design_preview_png FROM orders WHERE preview_public_token = ?",
    [token],
  );
  if (!row?.design_preview_png) return null;
  return decodePngDataUrl(row.design_preview_png);
}
