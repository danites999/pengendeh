"use client";
import { useState } from "react";
import type { Goal } from "@/types";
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
  onPurchase?: () => void;
  onInvite?: () => void;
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
}: Props) {
  const [showHistory, setShowHistory] = useState(false);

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

  const isGroup = goal.type === "group";
  const isOwner = !isGroup || !goal.ownerId || goal.ownerId === currentUserId;
  const acceptedMembers = (goal.members ?? []).filter((m) => m.status === "accepted");

  return (
    <article className="card flex flex-col justify-between gap-4 p-4 sm:p-5">
      <div className="space-y-3">
        {/* Header kategori & badge grup */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border-2 border-line bg-mango/40 px-2.5 py-0.5 text-xs font-extrabold">
            <span aria-hidden>{cat.emoji}</span>
            {cat.label}
          </span>

          {isGroup && (
            <span className="inline-flex items-center gap-1 rounded-full border-2 border-line bg-mint px-2.5 py-0.5 text-xs font-extrabold text-[#16132e]">
              👥 Grup · @{goal.ownerName || "pembuat"}
            </span>
          )}
        </div>

        {/* Gambar opsional */}
        {goal.imageUrl && (
          <div className="overflow-hidden rounded-xl border-2 border-line bg-bg">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={goal.imageUrl} alt={goal.title} className="h-36 w-full object-cover" />
          </div>
        )}

        {/* Judul & link produk */}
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

        {/* Progress Bar */}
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

        {/* Info target tanggal & setoran */}
        <div className="rounded-xl border-2 border-dashed border-line p-3 text-xs leading-relaxed">
          {done ? (
            <p className="font-bold text-ink">🎉 Target tercapai! Siap dibeli kapan saja.</p>
          ) : (
            <>
              <p>
                Target: <b>{fmtDate(goal.targetDate)}</b> · Sisa: <b><Rp value={left} /></b>
              </p>
              <p className="mt-0.5 text-muted">
                Saran nabung: <b className="text-ink"><Rp value={perPeriod} /></b> / {goal.frequency}
              </p>
            </>
          )}

          {isGroup && (
            <p className="mt-1.5 border-t border-dashed border-line pt-1.5 font-semibold text-muted">
              Anggota bergabung: <b className="text-ink">{acceptedMembers.length + 1} orang</b>
              {acceptedMembers.length > 0 && (
                <span>
                  {" "}
                  (@{goal.ownerName}, {acceptedMembers.map((m) => `@${m.profile?.username || m.profile?.full_name}`).join(", ")})
                </span>
              )}
            </p>
          )}
        </div>

        {/* Riwayat Setoran Collapsible */}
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
                    <li key={d.id} className="flex items-center justify-between gap-2 border-b border-dashed border-line pb-1 last:border-none last:pb-0">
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

      {/* Tombol Aksi (Mobile & Desktop Friendly) */}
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

        {/* Tombol khusus pembuat wishlist (Edit, Ajak Teman, Hapus) */}
        {isOwner && (
          <div className="flex flex-wrap items-center gap-2">
            {isGroup && onInvite && (
              <button
                type="button"
                className="btn flex-1 !py-1.5 text-xs"
                onClick={onInvite}
              >
                👥 Ajak
              </button>
            )}
            <button
              type="button"
              className="btn flex-1 !py-1.5 text-xs"
              onClick={onEdit}
            >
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
      </div>
    </article>
  );
}
