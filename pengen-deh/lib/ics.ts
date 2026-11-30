// Ekspor jadwal setoran ke file kalender (.ics) lengkap dengan alarm pengingat.
// Dibuka di Google Calendar (Android) maupun Kalender iPhone. UID tetap per impian+tanggal, jadi impor ulang memperbarui event, bukan menggandakan.
import type { Goal } from "@/types";
import { buildSchedule, parseISO, todayISO } from "./calculator";

export interface IcsOptions { time: string; dayBefore: boolean; origin: string }

const MAX_EVENTS = 120;
const pad = (n: number) => String(n).padStart(2, "0");
const local = (d: Date) => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}T${pad(d.getHours())}${pad(d.getMinutes())}00`; // waktu "floating": ikut zona waktu HP
const rp = (n: number) => "Rp " + Math.round(n).toLocaleString("id-ID");
const esc = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");

/** Lipat baris panjang (maks 75 byte per baris sesuai RFC 5545), aman untuk emoji. */
function fold(line: string) {
  const enc = new TextEncoder(); const out: string[] = []; let cur = ""; let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    if (bytes + b > 73) { out.push(cur); cur = " " + ch; bytes = 1 + b; } else { cur += ch; bytes += b; }
  }
  out.push(cur);
  return out.join("\r\n");
}

export function buildIcs(goals: Goal[], opt: IcsOptions) {
  const today = todayISO();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const seq = Math.floor(Date.now() / 1000);
  const [hh, mm] = /^\d{2}:\d{2}$/.test(opt.time) ? opt.time.split(":").map(Number) : [8, 0];

  const all = goals
    .flatMap((g) => { const s = buildSchedule(g); return s.items.filter((i) => !i.done && i.date >= today && i.amount > 0).map((i) => ({ g, i, rem: s.remaining })); })
    .sort((a, b) => a.i.date.localeCompare(b.i.date) || a.g.title.localeCompare(b.g.title));
  const used = all.slice(0, MAX_EVENTS);

  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Pengen Deh//Jadwal Nabung//ID", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "X-WR-CALNAME:Pengen Deh - Jadwal Nabung"];
  for (const { g, i, rem } of used) {
    const start = parseISO(i.date); start.setHours(hh, mm, 0, 0);
    const end = new Date(start.getTime() + 30 * 60000);
    lines.push(
      "BEGIN:VEVENT",
      `UID:${g.id}-${i.date}@pengen-deh`, `DTSTAMP:${stamp}`, `SEQUENCE:${seq}`,
      `SUMMARY:${esc(`💰 Nabung ${rp(i.amount)} - ${g.title}`)}`,
      `DESCRIPTION:${esc(`Sisihkan ${rp(i.amount)} untuk "${g.title}". Sisa yang perlu dikumpulkan ${rp(rem)}.\nCatat setoranmu di ${opt.origin}`)}`,
      `DTSTART:${local(start)}`, `DTEND:${local(end)}`, "TRANSP:TRANSPARENT",
      "BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Waktunya menabung", "TRIGGER:PT0S", "END:VALARM",
    );
    if (opt.dayBefore) lines.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:Besok jadwal menabung", "TRIGGER:-P1D", "END:VALARM");
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return { text: lines.map(fold).join("\r\n") + "\r\n", count: used.length, total: all.length };
}
