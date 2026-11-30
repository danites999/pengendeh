"use client";
import { useMemo, useState } from "react";
import type { Goal } from "@/types";
import { ScheduleItem, calcNeeds, fmtDate, remaining, todayISO } from "@/lib/calculator";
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
    <div className="space-y-4">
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

      {scheduleRows.length === 0 ? (
        <div className="card p-6 text-center text-sm text-muted">Tidak ada jadwal tersisa sebelum tanggal target.</div>
      ) : (
        <div className="space-y-2">
          {scheduleRows.map(({ goal, item }) => (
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
          ))}
        </div>
      )}
    </div>
  );
}
