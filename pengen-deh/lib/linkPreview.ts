import { supabase } from "./supabase";

/** Minta server mengambil gambar produk dari sebuah link. Mengembalikan null kalau situs tidak menyediakannya. */
export async function fetchProductImage(url: string): Promise<string | null> {
  const token = (await supabase.auth.getSession()).data.session?.access_token;
  if (!token) throw new Error("Sesi login tidak ditemukan.");
  const res = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? "Gagal mengambil gambar.");
  return body.image ?? null;
}
