"use client";
import { useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { groupRepository } from "@/lib/groupRepository";
import { calcNeeds, fmtDate, isDone, remaining, todayISO, totalTarget } from "@/lib/calculator";
import type { Goal, GoalMember } from "@/types";
import { Rp } from "./Privacy";

interface Props {
  currentUserId: string;
  goals: Goal[];
  onAccepted: () => void;
  onQuickDeposit?: (goal: Goal) => void;
}

interface SavingReminder {
  id: string;
  goal: Goal;
  dueDate: string;
  whenLabel: "Besok" | "Hari ini";
  amount: number;
}

function parseLocalISO(iso: string): Date {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function toLocalISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function addDaysISO(iso: string, days: number): string {
  const d = parseLocalISO(iso);
  d.setDate(d.getDate() + days);
  return toLocalISO(d);
}

function isScheduledOnDate(goal: Goal, checkISO: string): boolean {
  if (!goal.startDate || !goal.targetDate) return false;
  if (checkISO < goal.startDate || checkISO > goal.targetDate) return false;

  const start = parseLocalISO(goal.startDate);
  const check = parseLocalISO(checkISO);

  if (goal.frequency === "harian") {
    return true;
  }

  if (goal.frequency === "mingguan") {
    const diffDays = Math.round((check.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays % 7 === 0;
  }

  // Bulanan: jatuh pada tanggal yang sama setiap bulan (atau akhir bulan jika tanggal melebihi jumlah hari bulan tsb)
  const targetDay = start.getDate();
  const lastDayOfCheckMonth = new Date(check.getFullYear(), check.getMonth() + 1, 0).getDate();
  const effectiveDay = Math.min(targetDay, lastDayOfCheckMonth);
  return check.getDate() === effectiveDay;
}

function getSuggestedAmount(goal: Goal, currentUserId: string, fromISO: string): number {
  const isGroup = goal.type === "group";
  if (!isGroup) {
    const n = calcNeeds(remaining(goal), fromISO, goal.targetDate);
    return goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;
  }

  const acceptedMembers = (goal.members ?? []).filter((m) => m.status === "accepted" && m.user_id !== goal.ownerId);
  const participantCount = 1 + acceptedMembers.length;

  const sharePct =
    goal.splitMode === "custom" && goal.customSplits && typeof goal.customSplits[currentUserId] === "number"
      ? goal.customSplits[currentUserId]
      : 100 / Math.max(1, participantCount);

  const targetShare = Math.round(totalTarget(goal) * (sharePct / 100));
  const savedByUser = goal.deposits
    .filter((d) => d.contributorId === currentUserId || (!d.contributorId && currentUserId === goal.ownerId))
    .reduce((s, d) => s + d.amount, 0);
  const remShare = Math.max(0, targetShare - savedByUser);

  const n = calcNeeds(remShare, fromISO, goal.targetDate);
  return goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;
}

export default function NotificationBell({ currentUserId, goals, onAccepted, onQuickDeposit }: Props) {
  const [invites, setInvites] = useState<GoalMember[]>([]);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);

  const loadInvites = async () => {
    try {
      const data = await groupRepository.getPendingInvitations(currentUserId);
      setInvites(data);
    } catch {}
  };

  useEffect(() => {
    if (!currentUserId) return;
    void loadInvites();

    const ch = supabase
      .channel(`invites-${currentUserId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "goal_members", filter: `user_id=eq.${currentUserId}` },
        () => void loadInvites()
      )
      .subscribe();

    return () => {
      void supabase.removeChannel(ch);
    };
  }, [currentUserId]);

  const reminders = useMemo<SavingReminder[]>(() => {
    const today = todayISO();
    const tomorrow = addDaysISO(today, 1);
    const list: SavingReminder[] = [];

    for (const g of goals) {
      if (g.purchasedAt || isDone(g)) continue;

      const checks: { date: string; whenLabel: "Hari ini" | "Besok" }[] = [
        { date: today, whenLabel: "Hari ini" },
        { date: tomorrow, whenLabel: "Besok" },
      ];

      for (const c of checks) {
        if (!isScheduledOnDate(g, c.date)) continue;

        // Cek apakah user sudah setor untuk jadwal tanggal tersebut
        const alreadyPaid = g.deposits.some((d) => {
          const sameDate = d.scheduleDate === c.date || d.date === c.date;
          if (!sameDate) return false;
          if (g.type === "group") {
            return d.contributorId === currentUserId || (!d.contributorId && g.ownerId === currentUserId);
          }
          return true;
        });

        if (alreadyPaid) continue;

        const from = g.startDate > today ? g.startDate : today;
        const amount = getSuggestedAmount(g, currentUserId, from);
        if (amount <= 0) continue;

        const id = `${g.id}-${c.date}`;
        if (dismissedIds.includes(id)) continue;

        list.push({
          id,
          goal: g,
          dueDate: c.date,
          whenLabel: c.whenLabel,
          amount,
        });
      }
    }

    return list;
  }, [goals, currentUserId, dismissedIds]);

  async function respond(id: string, decision: "accepted" | "declined") {
    setBusyId(id);
    try {
      await groupRepository.respondToInvitation(id, decision);
      setInvites((prev) => prev.filter((x) => x.id !== id));
      if (decision === "accepted") {
        setOpen(false);
        onAccepted();
      }
    } catch {
      alert("Gagal memproses ajakan.");
    } finally {
      setBusyId(null);
    }
  }

  const totalNotif = invites.length + reminders.length;

  return (
    <div className="relative">
      <button
        type="button"
        className="btn relative"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label="Notifikasi"
      >
        🔔
        {totalNotif > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-line bg-pink text-xs font-extrabold text-white">
            {totalNotif}
          </span>
        )}
      </button>

      {open && (
        <>
          <div
            className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent"
            onClick={() => setOpen(false)}
            aria-hidden
          />

          <div className="card fixed inset-x-4 top-20 z-50 overflow-hidden bg-surface p-0 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96">
            <div className="flex items-center justify-between border-b-2 border-line bg-mango px-4 py-2.5 text-[#16132e]">
              <span className="font-display text-sm font-extrabold">🔔 Notifikasi</span>
              <div className="flex items-center gap-2">
                {totalNotif > 0 && <span className="text-xs font-bold">{totalNotif} baru</span>}
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  aria-label="Tutup notifikasi"
                  className="rounded-lg border border-line bg-white/80 px-2 py-0.5 text-xs font-extrabold"
                >
                  ✕
                </button>
              </div>
            </div>

            <div className="max-h-[65vh] divide-y-2 divide-dashed divide-line overflow-y-auto sm:max-h-96">
              {totalNotif === 0 ? (
                <p className="p-5 text-center text-sm text-muted">Belum ada notifikasi baru.</p>
              ) : (
                <>
                  {/* Pengingat Jadwal Nabung dari Kalender */}
                  {reminders.map((rem) => (
                    <div key={rem.id} className="space-y-2.5 p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <span
                            className={`inline-block rounded-full border border-line px-2 py-0.5 text-[11px] font-extrabold ${
                              rem.whenLabel === "Hari ini"
                                ? "bg-pink text-white"
                                : "bg-mint text-[#16132e]"
                            }`}
                          >
                            🗓️ Pengingat Nabung · {rem.whenLabel}
                          </span>
                          <div className="font-display text-base font-extrabold leading-snug text-ink">
                            {rem.goal.title}
                          </div>
                          <p className="text-xs leading-relaxed text-muted">
                            {rem.whenLabel === "Besok" ? (
                              <>
                                Besok ({fmtDate(rem.dueDate)}) jadwal nabungmu sebesar{" "}
                                <b className="text-ink"><Rp value={rem.amount} /></b>.
                              </>
                            ) : (
                              <>
                                Hari ini ({fmtDate(rem.dueDate)}) waktunya nabung sebesar{" "}
                                <b className="text-ink"><Rp value={rem.amount} /></b>.
                              </>
                            )}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setDismissedIds((prev) => [...prev, rem.id])}
                          title="Tandai sudah dibaca"
                          className="shrink-0 rounded-lg border border-line px-1.5 py-0.5 text-[11px] font-bold text-muted hover:bg-bg"
                        >
                          ✕
                        </button>
                      </div>

                      {onQuickDeposit && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            onQuickDeposit(rem.goal);
                          }}
                          className="btn btn-primary w-full !py-1.5 text-xs"
                        >
                          + Catat Tabungan Sekarang
                        </button>
                      )}
                    </div>
                  ))}

                  {/* Undangan Wishlist Grup */}
                  {invites.map((inv) => {
                    const groupTitle = inv.goal?.title || "Wishlist Grup";
                    const inviterName = inv.inviter?.username || inv.inviter?.full_name || "seseorang";
                    return (
                      <div key={inv.id} className="space-y-3 p-4">
                        <div className="space-y-1">
                          <span className="inline-block rounded-full border border-line bg-mango/60 px-2 py-0.5 text-[11px] font-extrabold text-[#16132e]">
                            👥 Undangan Wishlist Grup
                          </span>
                          <div className="font-display text-base font-extrabold leading-snug text-ink">
                            🌟 {groupTitle}
                          </div>
                          <p className="text-xs text-muted">
                            Diajak nabung bareng oleh <b className="text-ink">@{inviterName}</b>
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={busyId === inv.id}
                            onClick={() => void respond(inv.id, "accepted")}
                            className="btn btn-primary flex-1 !py-1.5 text-xs"
                          >
                            ✅ Gabung
                          </button>
                          <button
                            type="button"
                            disabled={busyId === inv.id}
                            onClick={() => void respond(inv.id, "declined")}
                            className="btn flex-1 !py-1.5 text-xs"
                          >
                            ✕ Tolak
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
