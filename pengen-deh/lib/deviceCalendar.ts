import type { Goal } from "@/types";
import { calcNeeds, fmtDate, remaining, todayISO, totalTarget } from "./calculator";

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function parseDateParts(iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  return { y: y || 2026, m: m || 1, d: d || 1 };
}

function formatGoogleDateTime(iso: string, hour: number, minute: number): string {
  const { y, m, d } = parseDateParts(iso);
  return `${y}${pad(m)}${pad(d)}T${pad(hour)}${pad(minute)}00`;
}

function formatICSDateTime(iso: string, hour: number, minute: number): string {
  const { y, m, d } = parseDateParts(iso);
  return `${y}${pad(m)}${pad(d)}T${pad(hour)}${pad(minute)}00`;
}

function formatUntilDate(iso: string): string {
  const { y, m, d } = parseDateParts(iso);
  return `${y}${pad(m)}${pad(d)}T235959Z`;
}

function escapeICS(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function buildGoalReminderPayload(goal: Goal, currentUserId?: string) {
  const today = todayISO();
  const startDate = goal.startDate >= today ? goal.startDate : today;
  const target = totalTarget(goal);
  const left = remaining(goal);

  let amountPerPeriod = 0;
  if (goal.type === "group" && currentUserId) {
    const accepted = (goal.members ?? []).filter((m) => m.status === "accepted" && m.user_id !== goal.ownerId);
    const totalPeople = 1 + accepted.length;
    const sharePct =
      goal.splitMode === "custom" && goal.customSplits && typeof goal.customSplits[currentUserId] === "number"
        ? goal.customSplits[currentUserId]
        : 100 / Math.max(1, totalPeople);
    const targetShare = Math.round(target * (sharePct / 100));
    const savedShare = goal.deposits
      .filter((d) => d.contributorId === currentUserId || (!d.contributorId && currentUserId === goal.ownerId))
      .reduce((s, d) => s + d.amount, 0);
    const remShare = Math.max(0, targetShare - savedShare);
    const n = calcNeeds(remShare, startDate, goal.targetDate);
    amountPerPeriod = goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;
  } else {
    const n = calcNeeds(left, startDate, goal.targetDate);
    amountPerPeriod = goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;
  }

  const formattedRp = new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(amountPerPeriod);

  const freqLabel =
    goal.frequency === "harian" ? "Harian" : goal.frequency === "mingguan" ? "Mingguan" : "Bulanan";

  const title = `Nabung ${goal.title} (${formattedRp})`;
  const description = [
    `Pengingat Nabung ${freqLabel} — Pengen Deh`,
    `Impian: ${goal.title}`,
    `Nominal setoran: ${formattedRp} / ${goal.frequency}`,
    `Target tercapai: ${fmtDate(goal.targetDate)}`,
  ].join("\n");

  const rruleFreq =
    goal.frequency === "harian" ? "DAILY" : goal.frequency === "mingguan" ? "WEEKLY" : "MONTHLY";
  const until = formatUntilDate(goal.targetDate >= startDate ? goal.targetDate : startDate);
  const rrule = `FREQ=${rruleFreq};UNTIL=${until}`;

  return {
    startDate,
    title,
    description,
    rrule,
  };
}

/**
 * Membuka Google Calendar (Android / Desktop) dengan jadwal berulang & detail terisi otomatis.
 */
export function openGoogleCalendarReminder(goal: Goal, currentUserId?: string) {
  const { startDate, title, description, rrule } = buildGoalReminderPayload(goal, currentUserId);
  const dtStart = formatGoogleDateTime(startDate, 9, 0);
  const dtEnd = formatGoogleDateTime(startDate, 9, 30);

  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", title);
  url.searchParams.set("dates", `${dtStart}/${dtEnd}`);
  url.searchParams.set("details", description);
  url.searchParams.set("recur", `RRULE:${rrule}`);

  window.open(url.toString(), "_blank", "noopener,noreferrer");
}

/**
 * Memicu dialog "Tambah ke Kalender" bawaan iPhone (Apple Calendar) maupun kalender HP lainnya.
 * Menggunakan data URI text/calendar agar tetap jalan di mode Homescreen PWA iOS.
 */
export function openAppleOrDeviceCalendarICS(goal: Goal, currentUserId?: string) {
  const { startDate, title, description, rrule } = buildGoalReminderPayload(goal, currentUserId);
  const dtStart = formatICSDateTime(startDate, 9, 0);
  const dtEnd = formatICSDateTime(startDate, 9, 30);
  const dtStamp = formatUntilDate(todayISO());

  const icsLines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Pengen Deh//Pengingat Nabung//ID",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:pengendeh-${goal.id}@pengendeh.app`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `RRULE:${rrule}`,
    `SUMMARY:${escapeICS(title)}`,
    `DESCRIPTION:${escapeICS(description)}`,
    // Alarm pengingat 1: tepat jam 09:00 pada hari H
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:${escapeICS(title)}`,
    "TRIGGER:PT0M",
    "END:VALARM",
    // Alarm pengingat 2: H-1 (1 hari sebelumnya)
    "BEGIN:VALARM",
    "ACTION:DISPLAY",
    `DESCRIPTION:Besok jadwal ${escapeICS(title)}`,
    "TRIGGER:-P1D",
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];

  const icsContent = icsLines.join("\r\n");
  const dataUri = `data:text/calendar;charset=utf-8,${encodeURIComponent(icsContent)}`;

  // Di iOS Safari / iOS Homescreen PWA, navigasi langsung ke data URI text/calendar
  // memunculkan popup native Apple Calendar ("Tambahkan Semua / Add Event").
  const isIOS =
    typeof navigator !== "undefined" &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

  if (isIOS) {
    window.location.href = dataUri;
    return;
  }

  // Untuk Android / Desktop non-Google Calendar
  const blob = new Blob([icsContent], { type: "text/calendar;charset=utf-8" });
  const blobUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = blobUrl;
  a.download = `pengingat-nabung-${goal.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.ics`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(blobUrl), 2000);
}
