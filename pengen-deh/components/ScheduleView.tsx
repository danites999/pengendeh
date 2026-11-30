"use client";
import { useMemo, useState } from "react";
import type { Goal } from "@/types";
import { ScheduleItem, calcNeeds, fmtDate, remaining, todayISO, totalTarget } from "@/lib/calculator";
import { CATEGORIES } from "@/lib/categories";
import { Rp } from "./Privacy";

interface Props {
  goals: Goal[];
  onToggle: (goalId: string, item: ScheduleItem) => void;
}

interface CalendarEntry {
  goal: Goal;
  item: ScheduleItem;
}

const MONTH_NAMES = [
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];

const DAY_NAMES = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

function toISO(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addStep(iso: string, freq: Goal["frequency"], step: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const base = new Date(y, (m || 1) - 1, d || 1);

  if (freq === "harian") {
    base.setDate(base.getDate() + step);
  } else if (freq === "mingguan") {
    base.setDate(base.getDate() + step * 7);
  } else {
    const targetMonth = base.getMonth() + step;
    const year = base.getFullYear() + Math.floor(targetMonth / 12);
    const month = ((targetMonth % 12) + 12) % 12;
    const maxDay = new Date(year, month + 1, 0).getDate();
    base.setFullYear(year, month, Math.min(d || 1, maxDay));
  }

  return toISO(base.getFullYear(), base.getMonth(), base.getDate());
}

function getGoalPeriodAmount(g: Goal, fromISO: string): number {
  if (g.type === "group" && g.ownerId) {
    const accepted = (g.members ?? []).filter((m) => m.status === "accepted" && m.user_id !== g.ownerId);
    const totalPeople = 1 + accepted.length;
    const sharePct =
      g.splitMode === "custom" && g.customSplits && typeof g.customSplits[g.ownerId] === "number"
        ? g.customSplits[g.ownerId]
        : 100 / Math.max(1, totalPeople);
    const targetShare = Math.round(totalTarget(g) * (sharePct / 100));
    const savedShare = g.deposits
      .filter((d) => d.contributorId === g.ownerId || !d.contributorId)
      .reduce((s, d) => s + d.amount, 0);
    const remShare = Math.max(0, targetShare - savedShare);
    const needs = calcNeeds(remShare, fromISO, g.targetDate);
    return g.frequency === "harian" ? needs.perDay : g.frequency === "mingguan" ? needs.perWeek : needs.perMonth;
  }

  const needs = calcNeeds(remaining(g), fromISO, g.targetDate);
  return g.frequency === "harian" ? needs.perDay : g.frequency === "mingguan" ? needs.perWeek : needs.perMonth;
}

export default function ScheduleView({ goals, onToggle }: Props) {
  const today = todayISO();
  const [todayY, todayM] = today.split("-").map(Number);

  const [viewYear, setViewYear] = useState<number>(todayY || 2026);
  const [viewMonth, setViewMonth] = useState<number>((todayM || 1) - 1); // 0 - 11
  const [selectedDate, setSelectedDate] = useState<string>(today);
  const [selectedGoalId, setSelectedGoalId] = useState<string>("all");

  const filteredGoals = useMemo(
    () => (selectedGoalId === "all" ? goals : goals.filter((g) => g.id === selectedGoalId)),
    [goals, selectedGoalId]
  );

  // Petakan semua jadwal nabung per tanggal (YYYY-MM-DD -> CalendarEntry[])
  const entriesByDate = useMemo(() => {
    const map = new Map<string, CalendarEntry[]>();

    for (const g of filteredGoals) {
      const from = g.startDate > today ? g.startDate : today;
      const amount = getGoalPeriodAmount(g, from);
      const start = g.startDate || today;
      const end = g.targetDate || start;

      // Maksimal 400 langkah agar aman untuk jadwal harian hingga > 1 tahun
      for (let i = 0; i < 400; i++) {
        const date = addStep(start, g.frequency, i);
        if (date > end) break;

        const done = g.deposits.some((d) => d.scheduleDate === date || d.date === date);
        const missed = date < today && !done;

        const list = map.get(date) ?? [];
        list.push({
          goal: g,
          item: { date, amount, done, missed },
        });
        map.set(date, list);
      }
    }

    return map;
  }, [filteredGoals, today]);

  // Susun kotak hari untuk bulan yang sedang dilihat
  const calendarCells = useMemo(() => {
    const firstDayOfWeek = new Date(viewYear, viewMonth, 1).getDay(); // 0 (Min) - 6 (Sab)
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

    const cells: { iso: string | null; day: number | null }[] = [];
    for (let i = 0; i < firstDayOfWeek; i++) {
      cells.push({ iso: null, day: null });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ iso: toISO(viewYear, viewMonth, d), day: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ iso: null, day: null });
    }
    return cells;
  }, [viewYear, viewMonth]);

  // Ringkasan total jadwal pada bulan yang sedang tampil
  const monthSummary = useMemo(() => {
    const prefix = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-`;
    let totalDue = 0;
    let totalPaid = 0;
    let count = 0;

    entriesByDate.forEach((entries, date) => {
      if (!date.startsWith(prefix)) return;
      for (const e of entries) {
        count += 1;
        totalDue += e.item.amount;
        if (e.item.done) totalPaid += e.item.amount;
      }
    });

    return { totalDue, totalPaid, remainingDue: Math.max(0, totalDue - totalPaid), count };
  }, [entriesByDate, viewYear, viewMonth]);

  function prevMonth() {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  }

  function goToToday() {
    const [y, m] = today.split("-").map(Number);
    setViewYear(y);
    setViewMonth((m || 1) - 1);
    setSelectedDate(today);
  }

  if (goals.length === 0) {
    return (
      <div className="card p-6 text-center">
        Belum ada impian aktif untuk dijadwalkan di kalender.
      </div>
    );
  }

  const selectedEntries = entriesByDate.get(selectedDate) ?? [];

  return (
    <div className="space-y-4">
      {/* Header & Filter */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-display text-2xl font-extrabold">🗓️ Kalender Nabung</h2>
        <select
          aria-label="Filter impian"
          className="input w-auto !py-1.5 text-sm"
          value={selectedGoalId}
          onChange={(e) => setSelectedGoalId(e.target.value)}
        >
          <option value="all">Semua Impian ({goals.length})</option>
          {goals.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </select>
      </div>

      {/* Ringkasan Bulan Ini */}
      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <div className="card p-3">
          <div className="text-[11px] font-semibold text-muted sm:text-xs">Target Bulan Ini</div>
          <div className="mt-0.5 font-display text-sm font-extrabold sm:text-lg">
            <Rp value={monthSummary.totalDue} />
          </div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-semibold text-muted sm:text-xs">Sudah Disetor</div>
          <div className="mt-0.5 font-display text-sm font-extrabold text-mint sm:text-lg">
            <Rp value={monthSummary.totalPaid} />
          </div>
        </div>
        <div className="card p-3">
          <div className="text-[11px] font-semibold text-muted sm:text-xs">Sisa Bulan Ini</div>
          <div className="mt-0.5 font-display text-sm font-extrabold text-pink sm:text-lg">
            <Rp value={monthSummary.remainingDue} />
          </div>
        </div>
      </div>

      {/* Kalender Grid */}
      <div className="card overflow-hidden p-0">
        {/* Navigasi Bulan */}
        <div className="flex items-center justify-between border-b-2 border-line bg-mango px-3 py-3 text-[#16132e] sm:px-5">
          <button
            type="button"
            onClick={prevMonth}
            aria-label="Bulan sebelumnya"
            className="rounded-xl border-2 border-line bg-white px-3 py-1 text-xs font-extrabold hover:bg-bg sm:text-sm"
          >
            ◀
          </button>

          <div className="flex items-center gap-2">
            <h3 className="font-display text-lg font-extrabold sm:text-xl">
              {MONTH_NAMES[viewMonth]} {viewYear}
            </h3>
            <button
              type="button"
              onClick={goToToday}
              className="rounded-full border-2 border-line bg-white px-2.5 py-0.5 text-[11px] font-extrabold hover:bg-mint"
            >
              Hari Ini
            </button>
          </div>

          <button
            type="button"
            onClick={nextMonth}
            aria-label="Bulan berikutnya"
            className="rounded-xl border-2 border-line bg-white px-3 py-1 text-xs font-extrabold hover:bg-bg sm:text-sm"
          >
            ▶
          </button>
        </div>

        {/* Nama Hari */}
        <div className="grid grid-cols-7 border-b-2 border-line bg-bg text-center text-xs font-extrabold">
          {DAY_NAMES.map((day, i) => (
            <div
              key={day}
              className={`py-2 ${i === 0 ? "text-pink" : "text-ink"}`}
            >
              {day}
            </div>
          ))}
        </div>

        {/* Kotak Tanggal */}
        <div className="grid grid-cols-7 divide-x divide-y divide-line bg-surface">
          {calendarCells.map((cell, idx) => {
            if (!cell.iso || !cell.day) {
              return <div key={`empty-${idx}`} className="min-h-[76px] bg-bg/40 sm:min-h-[104px]" />;
            }

            const entries = entriesByDate.get(cell.iso) ?? [];
            const isToday = cell.iso === today;
            const isSelected = cell.iso === selectedDate;
            const isSunday = idx % 7 === 0;

            return (
              <button
                key={cell.iso}
                type="button"
                onClick={() => setSelectedDate(cell.iso!)}
                className={`flex min-h-[76px] flex-col items-stretch justify-start p-1 text-left transition sm:min-h-[104px] sm:p-1.5 ${
                  isSelected
                    ? "bg-mango/25 ring-2 ring-inset ring-ink"
                    : "hover:bg-mango/10"
                }`}
              >
                {/* Angka Tanggal */}
                <div className="mb-1 flex items-center justify-between">
                  <span
                    className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-extrabold ${
                      isToday
                        ? "border border-line bg-pink text-white"
                        : isSunday
                        ? "text-pink"
                        : "text-ink"
                    }`}
                  >
                    {cell.day}
                  </span>
                  {entries.length > 0 && (
                    <span className="hidden text-[10px] font-bold text-muted sm:inline">
                      {entries.length}x
                    </span>
                  )}
                </div>

                {/* Daftar Pengingat di Dalam Kotak Tanggal */}
                <div className="space-y-1">
                  {entries.slice(0, 2).map(({ goal, item }) => {
                    const cat = CATEGORIES.find((c) => c.id === goal.category);
                    return (
                      <div
                        key={goal.id}
                        className={`truncate rounded-md border border-line px-1 py-0.5 text-[10px] font-extrabold leading-tight sm:px-1.5 sm:text-[11px] ${
                          item.done
                            ? "bg-mint text-[#16132e] line-through opacity-80"
                            : item.missed
                            ? "bg-pink text-white"
                            : "bg-mango text-[#16132e]"
                        }`}
                        title={`${goal.title}: ${item.amount}`}
                      >
                        <div>
                          {cat?.emoji} {goal.title}
                        </div>
                        <div className="truncate font-mono text-[9px] font-bold sm:text-[10px]">
                          <Rp value={item.amount} />
                        </div>
                      </div>
                    );
                  })}

                  {entries.length > 2 && (
                    <div className="px-1 text-[10px] font-extrabold text-muted">
                      +{entries.length - 2} lagi
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>

        {/* Legenda Warna */}
        <div className="flex flex-wrap items-center gap-3 border-t-2 border-line bg-bg px-4 py-2 text-[11px] font-bold">
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-line bg-mango" /> Jadwal Nabung
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-line bg-mint" /> Sudah Disetor
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="h-3 w-3 rounded border border-line bg-pink" /> Terlewat
          </span>
        </div>
      </div>

      {/* Panel Detail Tanggal yang Dipilih */}
      <section className="card space-y-3 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-dashed border-line pb-2.5">
          <div>
            <div className="text-xs font-bold text-muted">Detail Jadwal Tanggal</div>
            <h3 className="font-display text-lg font-extrabold">
              📅 {fmtDate(selectedDate)} {selectedDate === today ? "(Hari Ini)" : ""}
            </h3>
          </div>
          {selectedEntries.length > 0 && (
            <div className="text-right">
              <div className="text-[11px] font-bold text-muted">Total Setoran Hari Ini</div>
              <div className="font-display text-base font-extrabold">
                <Rp value={selectedEntries.reduce((s, e) => s + e.item.amount, 0)} />
              </div>
            </div>
          )}
        </div>

        {selectedEntries.length === 0 ? (
          <p className="py-3 text-center text-sm text-muted">
            Tidak ada jadwal setoran nabung pada tanggal ini. Ketuk tanggal lain yang bertanda warna pada kalender di atas.
          </p>
        ) : (
          <div className="space-y-2.5">
            {selectedEntries.map(({ goal, item }) => {
              const cat = CATEGORIES.find((c) => c.id === goal.category);
              return (
                <div
                  key={goal.id}
                  className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-line p-3 ${
                    item.done ? "bg-mint/20" : item.missed ? "bg-pink/10" : "bg-bg"
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-display text-sm font-extrabold sm:text-base">
                        {cat?.emoji} {goal.title}
                      </span>
                      {goal.type === "group" && (
                        <span className="rounded-full border border-line bg-mint px-2 py-0.5 text-[10px] font-extrabold text-[#16132e]">
                          👥 Grup
                        </span>
                      )}
                      {item.missed && (
                        <span className="rounded-full bg-pink px-2 py-0.5 text-[10px] font-extrabold text-white">
                          Terlewat
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-muted">
                      Harus setor: <b className="text-ink"><Rp value={item.amount} /></b> ({goal.frequency})
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onToggle(goal.id, item)}
                    className={`btn !py-1.5 text-xs ${item.done ? "bg-mint !text-[#16132e]" : "btn-primary"}`}
                  >
                    {item.done ? "✅ Sudah Setor" : "+ Tandai Setor"}
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
