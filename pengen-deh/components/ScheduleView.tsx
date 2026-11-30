"use client";
import { useMemo, useState } from "react";
import type { Goal } from "@/types";
import { ScheduleItem, calcNeeds, fmtDate, remaining, todayISO } from "@/lib/calculator";
import { openAppleOrDeviceCalendarICS, openGoogleCalendarReminder } from "@/lib/deviceCalendar";
import { Rp } from "./Privacy";

interface Props {
  goals: Goal[];
  onToggle: (goalId: string, item: ScheduleItem) => void;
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

  return `${base.getFullYear()}-${String(base.getMonth() + 1).padStart(2, "0")}-${String(base.getDate()).padStart(2, "0")}`;
}

export default function ScheduleView({ goals, onToggle }: Props) {
  const [selectedGoalId, setSelectedGoalId] = useState<string>("all");
  const today = todayISO();

  const filteredGoals = useMemo(
    () => (selectedGoalId === "all" ? goals : goals.filter((g) => g.id === selectedGoalId)),
    [goals, selectedGoalId]
  );

  const scheduleRows = useMemo(() => {
    const rows: { goal: Goal; item: ScheduleItem }[] = [];

    for (const g of filteredGoals) {
      const from = g.startDate > today ? g.startDate : today;
      const needs = calcNeeds(remaining(g), from, g.targetDate);
      const amount =
        g.frequency === "harian" ? needs.perDay : g.frequency === "mingguan" ? needs.perWeek : needs.perMonth;

      for (let i = 0; i < 60; i++) {
        const date = addStep(g.startDate || today, g.frequency, i);
        if (date > g.targetDate) break;
        const done = g.deposits.some((d) => d.scheduleDate === date || d.date === date);
        const missed = date < today && !done;
        rows.push({
          goal: g,
          item: { date, amount, done, missed },
        });
      }
    }

    return rows.sort((a, b) => a.item.date.localeCompare(b.item.date));
  }, [filteredGoals, today]);

  if (goals.length === 0) {
    return (
      <div className="card p-6 text-center">
        Belum ada impian aktif untuk dijadwalkan di kalender.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Panel Sinkronisasi ke Kalender Bawaan HP (iPhone & Android) */}
      <section className="card space-y-3 bg-mango/30 p-4 sm:p-5">
        <div>
          <h2 className="font-display text-xl font-extrabold">📅 Pasang Pengingat di Kalender HP</h2>
          <p className="mt-1 text-xs text-muted sm:text-sm">
            Pilih impian di bawah untuk menyinkronkan jadwal nabung otomatis beserta alarm H-1 ke kalender iPhone atau Android.
          </p>
        </div>

        <div className="grid gap-2.5 sm:grid-cols-2">
          {goals.map((g) => (
            <div key={g.id} className="flex flex-col justify-between gap-2 rounded-xl border-2 border-line bg-surface p-3">
              <div>
                <div className="font-display text-sm font-extrabold">{g.title}</div>
                <div className="text-xs text-muted">
                  Jadwal {g.frequency} · mulai {fmtDate(g.startDate >= today ? g.startDate : today)}
                </div>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => openAppleOrDeviceCalendarICS(g)}
                  className="btn flex-1 justify-center !py-1.5 text-xs"
                >
                  🍎 Kalender iPhone
                </button>
                <button
                  type="button"
                  onClick={() => openGoogleCalendarReminder(g)}
                  className="btn btn-primary flex-1 justify-center !py-1.5 text-xs"
                >
                  📆 Google Calendar
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Filter & Daftar Jadwal */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-xl font-extrabold">🗓️ Daftar Jadwal Nabung</h3>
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

      {scheduleRows.length === 0 ? (
        <div className="card p-6 text-center text-sm text-muted">Tidak ada jadwal tersisa sebelum tanggal target.</div>
      ) : (
        <div className="space-y-2">
          {scheduleRows.map(({ goal, item }) => {
            return (
              <div
                key={`${goal.id}-${item.date}`}
                className={`card flex flex-wrap items-center justify-between gap-3 p-3.5 ${
                  item.done ? "bg-mint/20 opacity-80" : item.missed ? "border-pink bg-pink/10" : ""
                }`}
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-extrabold">{fmtDate(item.date)}</span>
                    {item.missed && (
                      <span className="rounded-full bg-pink px-2 py-0.5 text-[10px] font-extrabold text-white">
                        Terlewat
                      </span>
                    )}
                    {item.date === today && !item.done && (
                      <span className="rounded-full bg-mango px-2 py-0.5 text-[10px] font-extrabold text-[#16132e]">
                        Hari ini
                      </span>
                    )}
                  </div>
                  <div className="truncate text-xs font-semibold text-muted">{goal.title}</div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-display text-sm font-extrabold">
                    <Rp value={item.amount} />
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggle(goal.id, item)}
                    className={`btn !py-1.5 text-xs ${item.done ? "bg-mint !text-[#16132e]" : "btn-primary"}`}
                  >
                    {item.done ? "✅ Sudah" : "Tandai Setor"}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
