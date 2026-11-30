"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { groupRepository } from "@/lib/groupRepository";
import { calcNeeds, fmtDate, isDone, remaining, todayISO, totalTarget } from "@/lib/calculator";
import type { Goal, GoalMember, GoalNudge } from "@/types";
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

  if (goal.frequency === "harian") return true;

  if (goal.frequency === "mingguan") {
    const diffDays = Math.round((check.getTime() - start.getTime()) / (1000 * 60 * 60 * 24));
    return diffDays >= 0 && diffDays % 7 === 0;
  }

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

async function showSystemPushNotification(title: string, body: string, tag: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission !== "granted") return;

  try {
    if ("serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, {
        body,
        tag,
        icon: "/favicon.ico",
      });
      return;
    }
    new Notification(title, { body, tag });
  } catch {}
}

export default function NotificationBell({ currentUserId, goals, onAccepted, onQuickDeposit }: Props) {
  const [invites, setInvites] = useState<GoalMember[]>([]);
  const [nudges, setNudges] = useState<GoalNudge[]>([]);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [notifPerm, setNotifPerm] = useState<NotificationPermission | "unsupported">("default");
  const pushedTags = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (typeof window === "undefined" || !("Notification" in window)) {
      setNotifPerm("unsupported");
    } else {
      setNotifPerm(Notification.permission);
    }
  }, []);

  const loadAllNotifs = useCallback(async () => {
    if (!currentUserId) return;
    try {
      const [invData, nudgeData] = await Promise.all([
        groupRepository.getPendingInvitations(currentUserId),
        groupRepository.getUnreadNudges(currentUserId),
      ]);
      setInvites(invData);
      setNudges(nudgeData);
    } catch {}
  }, [currentUserId]);

  useEffect(() => {
    if (!currentUserId) return;
    void loadAllNotifs();

    // 1. Realtime WebSocket listener
    const ch = supabase
      .channel(`notifs-${currentUserId}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "goal_members", filter: `user_id=eq.${currentUserId}` },
        () => void loadAllNotifs()
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "goal_nudges", filter: `to_user_id=eq.${currentUserId}` },
        () => void loadAllNotifs()
      )
      .subscribe();

    // 2. Auto-sync saat pengguna kembali membuka aplikasi dari homescreen / tab lain
    const handleResume = () => {
      if (document.visibilityState === "visible") {
        void loadAllNotifs();
      }
    };
    window.addEventListener("focus", handleResume);
    document.addEventListener("visibilitychange", handleResume);

    // 3. Fallback polling ringan setiap 10 detik jika WebSocket dijeda oleh OS HP
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadAllNotifs();
      }
    }, 10000);

    return () => {
      void supabase.removeChannel(ch);
      window.removeEventListener("focus", handleResume);
      document.removeEventListener("visibilitychange", handleResume);
      window.clearInterval(timer);
    };
  }, [currentUserId, loadAllNotifs]);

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

  // Kirim Push Notification HP otomatis untuk undangan, pengingat & colek teman yang baru masuk
  useEffect(() => {
    if (notifPerm !== "granted") return;

    for (const inv of invites) {
      const tag = `invite-${inv.id}`;
      if (pushedTags.current.has(tag)) continue;
      pushedTags.current.add(tag);

      const senderName = inv.inviter?.username || inv.inviter?.full_name || "Teman";
      const groupTitle = inv.goal?.title || "Wishlist Grup";
      void showSystemPushNotification(
        `🌟 ${groupTitle}`,
        `@${senderName} mengundangmu gabung nabung bareng!`,
        tag
      );
    }

    for (const rem of reminders) {
      const tag = `rem-${rem.id}`;
      if (pushedTags.current.has(tag)) continue;
      pushedTags.current.add(tag);

      const rp = new Intl.NumberFormat("id-ID", {
        style: "currency",
        currency: "IDR",
        maximumFractionDigits: 0,
      }).format(rem.amount);

      void showSystemPushNotification(
        `🗓️ Pengingat Nabung (${rem.whenLabel})`,
        `${rem.whenLabel} jadwal nabung "${rem.goal.title}" sebesar ${rp}.`,
        tag
      );
    }

    for (const n of nudges) {
      const tag = `nudge-${n.id}`;
      if (pushedTags.current.has(tag)) continue;
      pushedTags.current.add(tag);

      const senderName = n.sender?.username || n.sender?.full_name || "Teman";
      void showSystemPushNotification(
        `👋 Colek Nabung dari @${senderName}`,
        n.message || `Yuk setor tabungan untuk "${n.goal?.title || "Wishlist Grup"}"!`,
        tag
      );
    }
  }, [invites, reminders, nudges, notifPerm]);

  async function enablePushNotif() {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    try {
      const perm = await Notification.requestPermission();
      setNotifPerm(perm);
      if (perm === "granted") {
        void showSystemPushNotification(
          "🔔 Notifikasi Pengen Deh Aktif!",
          "Undangan grup, pengingat jadwal nabung, dan colek teman akan muncul otomatis.",
          "welcome-notif"
        );
      }
    } catch {}
  }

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

  async function dismissNudge(id: string) {
    setNudges((prev) => prev.filter((x) => x.id !== id));
    await groupRepository.markNudgeRead(id);
  }

  const totalNotif = invites.length + reminders.length + nudges.length;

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

            {notifPerm === "default" && (
              <div className="flex items-center justify-between gap-2 border-b-2 border-line bg-mint/30 px-4 py-2.5 text-xs">
                <span className="font-semibold">Aktifkan notifikasi di layar HP?</span>
                <button
                  type="button"
                  onClick={() => void enablePushNotif()}
                  className="rounded-lg border border-line bg-ink px-2.5 py-1 font-extrabold text-bg"
                >
                  Aktifkan
                </button>
              </div>
            )}

            <div className="max-h-[65vh] divide-y-2 divide-dashed divide-line overflow-y-auto sm:max-h-96">
              {totalNotif === 0 ? (
                <p className="p-5 text-center text-sm text-muted">Belum ada notifikasi baru.</p>
              ) : (
                <>
                  {nudges.map((n) => {
                    const senderName = n.sender?.username || n.sender?.full_name || "Pembuat Grup";
                    const targetGoal = goals.find((g) => g.id === n.goal_id);
                    return (
                      <div key={n.id} className="space-y-2.5 bg-mango/15 p-4">
                        <div className="flex items-start justify-between gap-2">
                          <div className="space-y-1">
                            <span className="inline-block rounded-full border border-line bg-mango px-2 py-0.5 text-[11px] font-extrabold text-[#16132e]">
                              👋 Colek Nabung dari @{senderName}
                            </span>
                            <div className="font-display text-base font-extrabold leading-snug text-ink">
                              {n.goal?.title || "Wishlist Grup"}
                            </div>
                            <p className="text-xs leading-relaxed text-muted">{n.message}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => void dismissNudge(n.id)}
                            title="Tutup"
                            className="shrink-0 rounded-lg border border-line px-1.5 py-0.5 text-[11px] font-bold text-muted hover:bg-bg"
                          >
                            ✕
                          </button>
                        </div>

                        {targetGoal && onQuickDeposit && (
                          <button
                            type="button"
                            onClick={() => {
                              void dismissNudge(n.id);
                              setOpen(false);
                              onQuickDeposit(targetGoal);
                            }}
                            className="btn btn-primary w-full !py-1.5 text-xs"
                          >
                            + Setor Sekarang
                          </button>
                        )}
                      </div>
                    );
                  })}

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
