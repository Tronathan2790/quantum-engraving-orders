import fs from "node:fs";
import path from "node:path";

import galleryFile from "@/data/gallery.json";

export type GalleryItem = {
  id: string;
  image: string;
  alt: string;
  itemType: string;
  caption: string;
  published: boolean;
};

export function publishedGalleryItems(root = process.cwd()): GalleryItem[] {
  const items = (galleryFile.galleryItems ?? []) as GalleryItem[];
  return items
    .filter((item) => {
      if (!item?.published) return false;
      if (!item.image?.startsWith("/gallery/")) return false;
      if (!item.alt?.trim() || !item.caption?.trim() || !item.itemType?.trim()) return false;
      const file = path.join(root, "public", item.image);
      return fs.existsSync(file) && fs.statSync(file).isFile();
    })
    .slice(0, 9);
}
