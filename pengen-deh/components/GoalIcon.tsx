"use client";
import { useEffect, useState } from "react";
import type { Category } from "@/types";
import { catOf } from "@/lib/categories";

/** Ikon impian: gambar produk kalau ada (dan berhasil dimuat), kalau tidak emoji kategori. */
export default function GoalIcon({ imageUrl, category }: { imageUrl?: string; category: Category }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [imageUrl]);
  const cat = catOf(category);
  const cls = "grid h-11 w-11 shrink-0 place-items-center overflow-hidden rounded-xl border-2 border-line text-xl";
  if (imageUrl && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <span className={cls}><img src={imageUrl} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} className="h-full w-full bg-white object-cover" /></span>;
  }
  return <span className={cls} style={{ background: cat.color }} aria-hidden>{cat.emoji}</span>;
}
