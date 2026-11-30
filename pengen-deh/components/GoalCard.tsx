"use client";
import { useState } from "react";
import type { Deposit, Goal } from "@/types";
import { calcNeeds, fmtDate, isDone, progressPct, remaining, savedAmount, todayISO, totalTarget } from "@/lib/calculator";
import { CATEGORIES } from "@/lib/categories";
import { Rp } from "./Privacy";

interface Props {
  goal: Goal;
  currentUserId?: string;
  onDeposit: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemoveDeposit: (depositId: string) => void;
  onVerifyDeposit?: (deposit: Deposit) => void;
  onNudgeMember?: (memberUserId: string, memberUsername: string, suggestedAmount: number) => void;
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

function formatDaysAhead(days: number): string {
  if (days <= 0) return "hari ini";
  const months = Math.floor(days / 30);
  const rem = days % 30;
  if (months > 0 && rem > 0) return `${months} bulan ${rem} hari`;
  if (months > 0) return `${months} bulan`;
  return `${days} hari`;
}

export default function GoalCard({
  goal,
  currentUserId,
  onDeposit,
  onEdit,
  onDelete,
  onRemoveDeposit,
  onVerifyDeposit,
  onNudgeMember,
  onPurchase,
  onInvite,
  onLeaveGroup,
}: Props) {
  const [showHistory, setShowHistory] = useState(false);
  const [showSim, setShowSim] = useState(false);
  const [extraBoost, setExtraBoost] = useState(0);
  const [nudgedIds, setNudgedIds] = useState<string[]>([]);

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

  // Perhitungan Simulasi "Kalau Nabung Lebih Cepat"
  const baseSimAmount = isGroup && mySplit ? mySplit.userPerPeriod : perPeriod;
  const baseSimLeft = isGroup && mySplit ? mySplit.remainingShare : left;
  const maxBoost = Math.max(50000, Math.round(baseSimAmount * 2));
  const stepBoost = goal.frequency === "harian" ? 5000 : goal.frequency === "mingguan" ? 25000 : 50000;

  const periodDays = goal.frequency === "harian" ? 1 : goal.frequency === "mingguan" ? 7 : 30;
  const normalPeriodsNeeded = baseSimAmount > 0 ? Math.ceil(baseSimLeft / baseSimAmount) : 0;
  const boostedPeriodsNeeded =
    baseSimAmount + extraBoost > 0 ? Math.ceil(baseSimLeft / (baseSimAmount + extraBoost)) : 0;
  const savedPeriods = Math.max(0, normalPeriodsNeeded - boostedPeriodsNeeded);
  const savedDaysEstimate = savedPeriods * periodDays;

  // Bagikan Kartu Progres ke WhatsApp
  function handleShareWhatsApp() {
    const fmt = (n: number) =>
      new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(n);

    const memberLines = splitBreakdown
      .map(
        (m) =>
          `• @${m.username} (${m.sharePct.toFixed(1).replace(/\.0$/, "")}%): ${fmt(m.savedByUser)} / ${fmt(m.targetShare)}`
      )
      .join("\n");

    const text = [
      `🌟 *Update Wishlist Grup: ${goal.title}*`,
      `📊 Progres: *${pct}%* (${fmt(saved)} / ${fmt(target)})`,
      `🎯 Target: ${fmtDate(goal.targetDate)} (${countdown.text})`,
      ``,
      `*Rincian Tabungan Anggota:*`,
      memberLines,
      ``,
      `Yuk semangat nabung bareng di *Pengen Deh*! 💪`,
    ].join("\n");

    const waUrl = `https://wa.me/?text=${encodeURIComponent(text)}`;
    window.open(waUrl, "_blank", "noopener,noreferrer");
  }

  return (
    <article className="card flex flex-col justify-between gap-4 p-4 sm:p-5">
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-mango/40 px-2.5 py-0.5 text-xs font-extrabold">
            <span aria-hidden>{cat.emoji}</span>
            {cat.label}
          </span>

          <div className="flex items-center gap-1.5">
            {isGroup && (
              <>
                <button
                  type="button"
                  onClick={handleShareWhatsApp}
                  title="Bagikan progres ke WhatsApp"
                  className="inline-flex items-center gap-1 rounded-full border-2 border-line bg-surface px-2.5 py-0.5 text-xs font-extrabold hover:bg-mint hover:text-[#16132e]"
                >
                  📲 Share WA
                </button>
                <span className="inline-flex items-center gap-1 rounded-full border-2 border-line bg-mint px-2.5 py-0.5 text-xs font-extrabold text-[#16132e]">
                  👥 {participants.length}
                </span>
              </>
            )}
          </div>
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

              {/* Simulasi "Kalau Nabung Lebih Cepat" (Slider) */}
              <div className="border-t border-dashed border-line pt-2">
                <button
                  type="button"
                  onClick={() => setShowSim((v) => !v)}
                  className="font-bold underline hover:text-pink"
                >
                  {showSim ? "▲ Tutup simulasi percepatan" : "⚡ Simulasi kalau nabung lebih cepat"}
                </button>

                {showSim && (
                  <div className="mt-2 space-y-2 rounded-lg border border-line bg-bg p-2.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-muted">Tambah setoran / {goal.frequency}:</span>
                      <span className="font-extrabold text-pink">
                        +<Rp value={extraBoost} />
                      </span>
                    </div>

                    <input
                      type="range"
                      min={0}
                      max={maxBoost}
                      step={stepBoost}
                      value={extraBoost}
                      onChange={(e) => setExtraBoost(Number(e.target.value))}
                      aria-label="Simulasi tambahan tabungan"
                      className="w-full accent-[#FF5C8A]"
                    />

                    <div className="text-[11px] leading-snug">
                      Total setoran jadi <b><Rp value={baseSimAmount + extraBoost} /></b> / {goal.frequency}.{" "}
                      {savedDaysEstimate > 0 ? (
                        <span className="font-extrabold text-mint">
                          🚀 Tercapai sekitar {formatDaysAhead(savedDaysEstimate)} lebih cepat!
                        </span>
                      ) : (
                        <span className="text-muted">Geser ke kanan untuk lihat percepatannya.</span>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Rincian Porsi & Tombol Colek Anggota */}
          {isGroup && splitBreakdown.length > 0 && (
            <div className="space-y-1.5 border-t border-dashed border-line pt-2">
              <div className="font-bold text-muted">Rincian porsi anggota:</div>
              {splitBreakdown.map((m) => {
                const canNudge = isOwner && !done && m.userId !== currentUserId && m.remainingShare > 0;
                const alreadyNudged = nudgedIds.includes(m.userId);
                return (
                  <div
                    key={m.userId}
                    className="flex flex-wrap items-center justify-between gap-1.5 rounded-lg bg-bg px-2 py-1.5"
                  >
                    <div className="min-w-0">
                      <div className="font-bold">
                        @{m.username}{" "}
                        <span className="text-[11px] font-normal text-muted">
                          ({m.sharePct.toFixed(1).replace(/\.0$/, "")}%)
                        </span>
                      </div>
                      {canNudge && onNudgeMember && (
                        <button
                          type="button"
                          disabled={alreadyNudged}
                          onClick={() => {
                            onNudgeMember(m.userId, m.username, m.userPerPeriod);
                            setNudgedIds((prev) => [...prev, m.userId]);
                          }}
                          className={`mt-1 inline-flex items-center gap-1 rounded-full border border-line px-2 py-0.5 text-[10px] font-extrabold ${
                            alreadyNudged
                              ? "bg-mint text-[#16132e]"
                              : "bg-mango/70 text-[#16132e] hover:bg-pink hover:text-white"
                          }`}
                        >
                          {alreadyNudged ? "✅ Tercolek" : "👋 Colek Nabung"}
                        </button>
                      )}
                    </div>

                    <span className="text-right">
                      <b><Rp value={m.savedByUser} /></b> / <Rp value={m.targetShare} />
                      {!done && m.remainingShare > 0 && (
                        <span className="block text-[11px] text-muted">
                          saran: <Rp value={m.userPerPeriod} />/{goal.frequency}
                        </span>
                      )}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Riwayat Setoran & Verifikasi */}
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
              <ul className="mt-2 max-h-48 space-y-1.5 overflow-y-auto rounded-xl border-2 border-line bg-bg p-2 text-xs">
                {[...goal.deposits].reverse().map((d) => {
                  const canDeleteDeposit = !isGroup || isOwner || d.contributorId === currentUserId;
                  return (
                    <li
                      key={d.id}
                      className="flex items-center justify-between gap-2 border-b border-dashed border-line pb-1.5 last:border-none last:pb-0"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1 font-bold">
                          <Rp value={d.amount} />
                          {isGroup && d.contributorName && (
                            <span className="font-normal text-muted">oleh @{d.contributorName}</span>
                          )}
                          {isGroup && d.verified && (
                            <span
                              title="Terverifikasi oleh pembuat grup"
                              className="rounded-full bg-mint px-1.5 py-0.2 text-[10px] font-extrabold text-[#16132e]"
                            >
                              ✅ Sah
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-muted">
                          {fmtDate(d.date)}
                          {d.method ? ` · ${d.method}` : ""}
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        {isGroup && isOwner && onVerifyDeposit && (
                          <button
                            type="button"
                            onClick={() => onVerifyDeposit(d)}
                            title={d.verified ? "Batalkan verifikasi" : "Verifikasi setoran ini"}
                            className={`rounded-lg border border-line px-1.5 py-0.5 text-[10px] font-extrabold ${
                              d.verified ? "bg-mint text-[#16132e]" : "bg-surface hover:bg-mint/50"
                            }`}
                          >
                            {d.verified ? "✓ Sah" : "Verifikasi"}
                          </button>
                        )}
                        {canDeleteDeposit && (
                          <button
                            type="button"
                            onClick={() => onRemoveDeposit(d.id)}
                            aria-label="Hapus setoran"
                            className="rounded-lg border border-line px-1.5 py-0.5 text-[11px] font-bold hover:bg-pink hover:text-white"
                          >
                            ✕
                          </button>
                        )}
                      </div>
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

          {done && onPurchase && isOwner && (
            <button type="button" className="btn bg-mint !py-2 text-xs !text-[#16132e] sm:text-sm" onClick={onPurchase}>
              🛍️ Tandai Dibeli
            </button>
          )}
        </div>

        {isOwner ? (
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
        ) : (
          isGroup &&
          onLeaveGroup && (
            <div className="flex items-center">
              <button
                type="button"
                className="btn w-full !py-1.5 text-xs hover:!bg-pink hover:!text-white"
                onClick={onLeaveGroup}
              >
                🚪 Keluar dari Grup
              </button>
            </div>
          )
        )}
      </div>
    </article>
  );
}
