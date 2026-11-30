"use client";
import { useState } from "react";
import type { Goal } from "@/types";
import { calcNeeds, fmtDate, isDone, progressPct, remaining, savedAmount, todayISO, totalTarget } from "@/lib/calculator";
import { CATEGORIES } from "@/lib/categories";
import { openAppleOrDeviceCalendarICS, openGoogleCalendarReminder } from "@/lib/deviceCalendar";
import { Rp } from "./Privacy";

interface Props {
  goal: Goal;
  currentUserId?: string;
  onDeposit: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemoveDeposit: (depositId: string) => void;
  onPurchase?: () => void;
  onInvite?: () => void;
  onLeaveGroup?: () => void;
}

function formatMonthsAndDaysLeft(todayStr: string, targetStr: string): { text: string; overdue: boolean } {
  const [y1, m1, d1] = todayStr.split("-").map(Number);
  const [y2, m2, d2] = targetStr.split("-").map(Number);
  const start = new Date(y1, (m1 || 1) - 1, d1 || 1);
  const end = new Date(y2, (m2 || 1) - 1, d2 || 1);

  const diffMs = end.getTime() - start.getTime();
  const totalDays = Math.round(diffMs / (1000 * 60 * 60 * 24));

  if (totalDays < 0) {
    return { text: `⚠️ Lewat ${Math.abs(totalDays)} hari`, overdue: true };
  }
  if (totalDays === 0) {
    return { text: "🔥 Hari ini batas target!", overdue: false };
  }

  let months = (end.getFullYear() - start.getFullYear()) * 12 + (end.getMonth() - start.getMonth());
  const anchor = new Date(start.getFullYear(), start.getMonth() + months, start.getDate());
  if (anchor > end) {
    months -= 1;
  }
  const afterMonths = new Date(start.getFullYear(), start.getMonth() + months, start.getDate());
  const remDays = Math.max(0, Math.round((end.getTime() - afterMonths.getTime()) / (1000 * 60 * 60 * 24)));

  if (months > 0 && remDays > 0) {
    return { text: `⏳ ${months} bulan ${remDays} hari lagi (${totalDays} hari)`, overdue: false };
  }
  if (months > 0) {
    return { text: `⏳ ${months} bulan lagi (${totalDays} hari)`, overdue: false };
  }
  return { text: `⏳ ${totalDays} hari lagi`, overdue: false };
}

export default function GoalCard({
  goal,
  currentUserId,
  onDeposit,
  onEdit,
  onDelete,
  onRemoveDeposit,
  onPurchase,
  onInvite,
  onLeaveGroup,
}: Props) {
  const [showHistory, setShowHistory] = useState(false);
  const [showCalPicker, setShowCalPicker] = useState(false);

  const cat = CATEGORIES.find((c) => c.id === goal.category) ?? CATEGORIES[CATEGORIES.length - 1];
  const target = totalTarget(goal);
  const saved = savedAmount(goal);
  const left = remaining(goal);
  const pct = progressPct(goal);
  const done = isDone(goal);

  const today = todayISO();
  const from = goal.startDate > today ? goal.startDate : today;
  const needs = calcNeeds(left, from, goal.targetDate);
  const perPeriod =
    goal.frequency === "harian" ? needs.perDay : goal.frequency === "mingguan" ? needs.perWeek : needs.perMonth;

  const countdown = formatMonthsAndDaysLeft(today, goal.targetDate);

  const isGroup = goal.type === "group";
  const isOwner = !isGroup || !goal.ownerId || goal.ownerId === currentUserId;
  const acceptedMembers = (goal.members ?? []).filter((m) => m.status === "accepted" && m.user_id !== goal.ownerId);

  const participants = isGroup
    ? [
        { userId: goal.ownerId || "owner", username: goal.ownerName || "Pembuat", isOwner: true },
        ...acceptedMembers.map((m) => ({
          userId: m.user_id,
          username: m.profile?.username || m.profile?.full_name || "Anggota",
          isOwner: false,
        })),
      ]
    : [];

  const splitBreakdown = participants.map((p) => {
    const sharePct =
      goal.splitMode === "custom" && goal.customSplits && typeof goal.customSplits[p.userId] === "number"
        ? goal.customSplits[p.userId]
        : 100 / Math.max(1, participants.length);

    const targetShare = Math.round(target * (sharePct / 100));
    const savedByUser = goal.deposits
      .filter((d) => d.contributorId === p.userId || (!d.contributorId && p.isOwner))
      .reduce((s, d) => s + d.amount, 0);
    const remainingShare = Math.max(0, targetShare - savedByUser);
    const userNeeds = calcNeeds(remainingShare, from, goal.targetDate);
    const userPerPeriod =
      goal.frequency === "harian"
        ? userNeeds.perDay
        : goal.frequency === "mingguan"
        ? userNeeds.perWeek
        : userNeeds.perMonth;

    return {
      ...p,
      sharePct,
      targetShare,
      savedByUser,
      remainingShare,
      userPerPeriod,
    };
  });

  const mySplit = splitBreakdown.find((s) => s.userId === currentUserId);

  return (
    <article className="card flex flex-col justify-between gap-4 p-4 sm:p-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-mango/40 px-2.5 py-0.5 text-xs font-extrabold">
            <span aria-hidden>{cat.emoji}</span>
            {cat.label}
          </span>

          {isGroup && (
            <span className="inline-flex items-center gap-1 rounded-full border-2 border-line bg-mint px-2.5 py-0.5 text-xs font-extrabold text-[#16132e]">
              👥 Grup ({participants.length} orang)
            </span>
          )}
        </div>

        {goal.imageUrl && (
          <div className="overflow-hidden rounded-xl border-2 border-line bg-bg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={goal.imageUrl} alt={goal.title} className="h-36 w-full object-cover" />
          </div>
        )}

        <div>
          <h3 className="break-words font-display text-xl font-extrabold leading-snug">{goal.title}</h3>
          {goal.productUrl && (
            <a
              href={goal.productUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-0.5 inline-block text-xs font-bold underline hover:text-pink"
            >
              🔗 Lihat referensi produk
            </a>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-baseline justify-between gap-2 text-sm">
            <span className="font-extrabold">
              <Rp value={saved} /> <span className="font-normal text-muted">/ <Rp value={target} /></span>
            </span>
            <span className="font-display text-sm font-extrabold">{pct}%</span>
          </div>
          <div className="h-3.5 w-full overflow-hidden rounded-full border-2 border-line bg-bg">
            <div
              className={`h-full transition-all ${done ? "bg-mint" : "bg-pink"}`}
              style={{ width: `${Math.min(100, pct)}%` }}
            />
          </div>
        </div>

        <div className="space-y-2 rounded-xl border-2 border-dashed border-line p-3 text-xs leading-relaxed">
          {done ? (
            <p className="font-bold text-ink">🎉 Target tercapai! Siap dibeli kapan saja.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span>
                  Target: <b>{fmtDate(goal.targetDate)}</b>
                </span>
                <span className={`font-extrabold ${countdown.overdue ? "text-pink" : "text-ink"}`}>
                  {countdown.text}
                </span>
              </div>

              <p>
                Sisa total: <b><Rp value={left} /></b>
              </p>

              {!isGroup ? (
                <p className="text-muted">
                  Saran nabung: <b className="text-ink"><Rp value={perPeriod} /></b> / {goal.frequency}
                </p>
              ) : (
                <div className="rounded-lg border border-line bg-mango/25 p-2">
                  <div className="font-extrabold text-ink">
                    {goal.splitMode === "custom"
                      ? "🎛️ Saran nabung (Persentase Kustom):"
                      : `⚖️ Saran nabung dibagi ${participants.length} orang:`}
                  </div>
                  {mySplit ? (
                    <p className="mt-0.5 text-ink">
                      Bagianmu ({mySplit.sharePct.toFixed(1).replace(/\.0$/, "")}%):{" "}
                      <b><Rp value={mySplit.userPerPeriod} /></b> / {goal.frequency}
                    </p>
                  ) : (
                    <p className="mt-0.5 text-ink">
                      Rata-rata per orang: <b><Rp value={Math.round(perPeriod / Math.max(1, participants.length))} /></b> /{" "}
                      {goal.frequency}
                    </p>
                  )}
                </div>
              )}
            </>
          )}

          {isGroup && splitBreakdown.length > 0 && (
            <div className="space-y-1.5 border-t border-dashed border-line pt-2">
              <div className="font-bold text-muted">Rincian porsi anggota:</div>
              {splitBreakdown.map((m) => (
                <div key={m.userId} className="flex flex-wrap items-center justify-between gap-1 rounded-lg bg-bg px-2 py-1">
                  <span className="font-bold">
                    @{m.username}{" "}
                    <span className="text-[11px] font-normal text-muted">
                      ({m.sharePct.toFixed(1).replace(/\.0$/, "")}%)
                    </span>
                  </span>
                  <span className="text-right">
                    <b><Rp value={m.savedByUser} /></b> / <Rp value={m.targetShare} />
                    {!done && m.remainingShare > 0 && (
                      <span className="block text-[11px] text-muted">
                        saran: <Rp value={m.userPerPeriod} />/{goal.frequency}
                      </span>
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        {goal.deposits.length > 0 && (
          <div>
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="text-xs font-bold underline hover:text-pink"
            >
              {showHistory ? "▲ Sembunyikan riwayat setoran" : `▼ Lihat riwayat setoran (${goal.deposits.length})`}
            </button>

            {showHistory && (
              <ul className="mt-2 max-h-40 space-y-1.5 overflow-y-auto rounded-xl border-2 border-line bg-bg p-2 text-xs">
                {[...goal.deposits].reverse().map((d) => {
                  const canDeleteDeposit = !isGroup || isOwner || d.contributorId === currentUserId;
                  return (
                    <li
                      key={d.id}
                      className="flex items-center justify-between gap-2 border-b border-dashed border-line pb-1 last:border-none last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="font-bold">
                          <Rp value={d.amount} />
                          {isGroup && d.contributorName && (
                            <span className="ml-1 font-normal text-muted">oleh @{d.contributorName}</span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted">{fmtDate(d.date)}</div>
                      </div>
                      {canDeleteDeposit && (
                        <button
                          type="button"
                          onClick={() => onRemoveDeposit(d.id)}
                          aria-label="Hapus setoran"
                          className="shrink-0 rounded-lg border border-line px-1.5 py-0.5 text-[11px] font-bold hover:bg-pink hover:text-white"
                        >
                          ✕
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Tombol Aksi */}
      <div className="space-y-2 border-t-2 border-line pt-3">
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn-primary flex-1 !py-2 text-xs sm:text-sm" onClick={onDeposit}>
            + Nabung
          </button>

          {!done && (
            <button
              type="button"
              className="btn !py-2 text-xs sm:text-sm"
              onClick={() => setShowCalPicker((v) => !v)}
              title="Pasang pengingat di kalender HP (iPhone / Android)"
            >
              📅 Pengingat HP
            </button>
          )}

          {done && onPurchase && isOwner && (
            <button type="button" className="btn bg-mint !py-2 text-xs !text-[#16132e] sm:text-sm" onClick={onPurchase}>
              🛍️ Tandai Dibeli
            </button>
          )}
        </div>

        {/* Pilihan Kalender iPhone & Android */}
        {showCalPicker && !done && (
          <div className="space-y-2 rounded-xl border-2 border-line bg-bg p-2.5 text-xs">
            <div className="flex items-center justify-between font-bold">
              <span>Pilih Kalender HP:</span>
              <button type="button" onClick={() => setShowCalPicker(false)} className="text-muted hover:text-ink">
                ✕
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  openAppleOrDeviceCalendarICS(goal, currentUserId);
                  setShowCalPicker(false);
                }}
                className="btn justify-center !py-1.5 text-[11px]"
              >
                🍎 iPhone (Apple)
              </button>
              <button
                type="button"
                onClick={() => {
                  openGoogleCalendarReminder(goal, currentUserId);
                  setShowCalPicker(false);
                }}
                className="btn justify-center !py-1.5 text-[11px]"
              >
                📆 Android (Google)
              </button>
            </div>
          </div>
        )}

        {isOwner && (
          <div className="flex flex-wrap items-center gap-2">
            {isGroup && onInvite && (
              <button type="button" className="btn flex-1 !py-1.5 text-xs" onClick={onInvite}>
                👥 Ajak / Porsi %
              </button>
            )}
            <button type="button" className="btn flex-1 !py-1.5 text-xs" onClick={onEdit}>
              ✏️ Edit
            </button>
            <button
              type="button"
              className="btn flex-1 !py-1.5 text-xs hover:!bg-pink hover:!text-white"
              onClick={onDelete}
            >
              🗑️ Hapus
            </button>
          </div>
        )}

        {!isOwner && isGroup && onLeaveGroup && (
          <div className="flex items-center">
            <button
              type="button"
              className="btn w-full !py-1.5 text-xs hover:!bg-pink hover:!text-white"
              onClick={onLeaveGroup}
            >
              🚪 Keluar dari Grup
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
