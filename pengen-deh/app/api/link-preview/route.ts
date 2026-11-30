// Mengambil gambar produk (og:image) dari sebuah link, dijalankan di server karena browser terblokir CORS.
// Aman: wajib login, hanya http/https port standar, menolak alamat internal (anti-SSRF), ada batas waktu dan ukuran.
import { NextRequest, NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

function isPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const v = ip.toLowerCase();
  if (v === "::1" || v === "::") return true;
  if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb)/.test(v);
}

async function assertPublic(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Hanya link http/https yang didukung.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("Port tidak diizinkan.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Alamat tidak diizinkan.");
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error("Alamat tidak diizinkan.");
}

async function readLimited(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return (await res.text()).slice(0, max);
  const dec = new TextDecoder(); let out = ""; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length; out += dec.decode(value, { stream: true });
    if (n >= max || /<\/head>/i.test(out)) { await reader.cancel(); break; }
  }
  return out;
}

async function fetchHtml(start: URL, signal: AbortSignal) {
  let u = start;
  for (let i = 0; i < 4; i++) {
    await assertPublic(u);
    const res = await fetch(u, {
      redirect: "manual", signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; PengenDehLinkPreview/1.0)", accept: "text/html,application/xhtml+xml", "accept-language": "id,en;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location"); if (!loc) throw new Error("Pengalihan tidak valid.");
      u = new URL(loc, u); continue;
    }
    if (!res.ok) throw new Error(`Situs menolak permintaan (${res.status}).`);
    if (!/html|xml/i.test(res.headers.get("content-type") ?? "")) throw new Error("Link ini bukan halaman web.");
    return { html: await readLimited(res, 600_000), finalUrl: u };
  }
  throw new Error("Terlalu banyak pengalihan.");
}

function extractImage(html: string, base: URL): string | null {
  const found: Record<string, string> = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content && !(key in found)) found[key] = attrs.content;
  }
  let raw: string | undefined = found["og:image:secure_url"] ?? found["og:image"] ?? found["twitter:image"] ?? found["twitter:image:src"];
  if (!raw) {
    const link = html.match(/<link\b[^>]*rel=["']image_src["'][^>]*>/i)?.[0];
    raw = link?.match(/href=["']([^"']+)["']/i)?.[1];
  }
  if (!raw) return null;
  try {
    const u = new URL(raw.replace(/&amp;/g, "&"), base);
    if (u.protocol === "http:") u.protocol = "https:"; // halaman kita https, gambar http akan diblokir browser
    return u.protocol === "https:" ? u.toString() : null;
  } catch { return null; }
}

export async function GET(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return fail("Harus login dulu.", 401);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return fail("Sesi login tidak valid.", 401);

  let target: URL;
  try { target = new URL(req.nextUrl.searchParams.get("url") ?? ""); } catch { return fail("Link tidak valid."); }
  try {
    const { html, finalUrl } = await fetchHtml(target, AbortSignal.timeout(8000));
    return NextResponse.json({ image: extractImage(html, finalUrl) });
  } catch (e) {
    const msg = e instanceof Error && e.name !== "TimeoutError" && e.name !== "AbortError" ? e.message : "Situs terlalu lama merespons.";
    return fail(msg, 422);
  }
}
// Mengambil gambar produk (og:image) dari sebuah link, dijalankan di server karena browser terblokir CORS.
// Aman: wajib login, hanya http/https port standar, menolak alamat internal (anti-SSRF), ada batas waktu dan ukuran.
import { NextRequest, NextResponse } from "next/server";
import { lookup } from "node:dns/promises";
import net from "node:net";
import { supabase } from "@/lib/supabase";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const fail = (error: string, status = 400) => NextResponse.json({ error }, { status });

function isPrivate(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const [a, b] = ip.split(".").map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  const v = ip.toLowerCase();
  if (v === "::1" || v === "::") return true;
  if (v.startsWith("::ffff:")) return isPrivate(v.slice(7));
  return /^(fc|fd|fe8|fe9|fea|feb)/.test(v);
}

async function assertPublic(u: URL) {
  if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("Hanya link http/https yang didukung.");
  if (u.port && u.port !== "80" && u.port !== "443") throw new Error("Port tidak diizinkan.");
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) throw new Error("Alamat tidak diizinkan.");
  const addrs = net.isIP(host) ? [{ address: host }] : await lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivate(a.address))) throw new Error("Alamat tidak diizinkan.");
}

async function readLimited(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return (await res.text()).slice(0, max);
  const dec = new TextDecoder(); let out = ""; let n = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    n += value.length; out += dec.decode(value, { stream: true });
    if (n >= max || /<\/head>/i.test(out)) { await reader.cancel(); break; }
  }
  return out;
}

async function fetchHtml(start: URL, signal: AbortSignal) {
  let u = start;
  for (let i = 0; i < 4; i++) {
    await assertPublic(u);
    const res = await fetch(u, {
      redirect: "manual", signal,
      headers: { "user-agent": "Mozilla/5.0 (compatible; PengenDehLinkPreview/1.0)", accept: "text/html,application/xhtml+xml", "accept-language": "id,en;q=0.8" },
    });
    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get("location"); if (!loc) throw new Error("Pengalihan tidak valid.");
      u = new URL(loc, u); continue;
    }
    if (!res.ok) throw new Error(`Situs menolak permintaan (${res.status}).`);
    if (!/html|xml/i.test(res.headers.get("content-type") ?? "")) throw new Error("Link ini bukan halaman web.");
    return { html: await readLimited(res, 600_000), finalUrl: u };
  }
  throw new Error("Terlalu banyak pengalihan.");
}

function extractImage(html: string, base: URL): string | null {
  const found: Record<string, string> = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) ?? []) {
    const attrs: Record<string, string> = {};
    for (const m of tag.matchAll(/([a-zA-Z:_-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? "";
    const key = (attrs.property || attrs.name || "").toLowerCase();
    if (key && attrs.content && !(key in found)) found[key] = attrs.content;
  }
  let raw = found["og:image:secure_url"] ?? found["og:image"] ?? found["twitter:image"] ?? found["twitter:image:src"];
  if (!raw) {
    const link = html.match(/<link\b[^>]*rel=["']image_src["'][^>]*>/i)?.[0];
    raw = link?.match(/href=["']([^"']+)["']/i)?.[1];
  }
  if (!raw) return null;
  try {
    const u = new URL(raw.replace(/&amp;/g, "&"), base);
    if (u.protocol === "http:") u.protocol = "https:"; // halaman kita https, gambar http akan diblokir browser
    return u.protocol === "https:" ? u.toString() : null;
  } catch { return null; }
}

export async function GET(req: NextRequest) {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token) return fail("Harus login dulu.", 401);
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data.user) return fail("Sesi login tidak valid.", 401);

  let target: URL;
  try { target = new URL(req.nextUrl.searchParams.get("url") ?? ""); } catch { return fail("Link tidak valid."); }
  try {
    const { html, finalUrl } = await fetchHtml(target, AbortSignal.timeout(8000));
    return NextResponse.json({ image: extractImage(html, finalUrl) });
  } catch (e) {
    const msg = e instanceof Error && e.name !== "TimeoutError" && e.name !== "AbortError" ? e.message : "Situs terlalu lama merespons.";
    return fail(msg, 422);
  }
}
