"use client";
import type { Goal } from "@/types";
import { calcNeeds, daysLeft, fmtDate, hostOf, isDone, paceStatus, progressPct, remaining, savedAmount, todayISO, totalTarget } from "@/lib/calculator";
import { catOf } from "@/lib/categories";
import GoalIcon from "./GoalIcon";
import { Rp } from "./Privacy";

interface Props {
  goal: Goal;
  currentUserId?: string;
  onDeposit: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onRemoveDeposit: (id: string) => void;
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
  const cat = catOf(goal.category);
  const done = isDone(goal);
  const pct = progressPct(goal);
  const left = daysLeft(goal);
  const today = todayISO();
  const n = calcNeeds(remaining(goal), goal.startDate > today ? goal.startDate : today, goal.targetDate);
  const pace = paceStatus(goal);
  const unit = goal.frequency === "harian" ? "hari" : goal.frequency === "mingguan" ? "minggu" : "bulan";
  const countdown = done ? "🎉 Tercapai!" : left < 0 ? `Lewat ${-left} hari` : left === 0 ? "Hari ini batasnya!" : `${left} hari lagi`;

  const isGroup = goal.type === "group";
  const isOwner = !isGroup || goal.ownerId === currentUserId;
  const acceptedCount = (goal.members ?? []).filter((m) => m.status === "accepted").length;

  // Hitung total kontribusi per anggota untuk wishlist grup
  const memberTotals = isGroup
    ? Object.values(
        goal.deposits.reduce<Record<string, { name: string; total: number }>>((acc, d) => {
          const key = d.contributorId || d.contributorName || "anon";
          if (!acc[key]) acc[key] = { name: d.contributorName || "Anggota", total: 0 };
          acc[key].total += d.amount;
          return acc;
        }, {})
      )
    : [];

  return (
    <article className="card flex flex-col gap-3 p-4">
      <header className="flex items-start gap-3">
        <GoalIcon imageUrl={goal.imageUrl} category={goal.category} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h3 className="font-display text-lg font-extrabold leading-tight">{goal.title}</h3>
            {isGroup && (
              <span className="rounded-full border border-line bg-mint/40 px-2 py-0.5 text-[11px] font-extrabold">
                👥 Grup ({acceptedCount + 1})
              </span>
            )}
          </div>
          <p className="text-sm text-muted">
            {cat.label} · target {fmtDate(goal.targetDate, { day: "numeric", month: "short", year: "numeric" })}
            {isGroup && !isOwner && goal.ownerName ? ` · dibuat ${goal.ownerName}` : ""}
          </p>
        </div>
        <span className={`shrink-0 rounded-full border-2 border-line px-2.5 py-0.5 text-xs font-bold ${done ? "bg-mint text-[#16132e]" : left < 0 ? "bg-pink text-white" : "bg-mango text-[#16132e]"}`}>{countdown}</span>
      </header>

      <div>
        <div className="h-4 overflow-hidden rounded-full border-2 border-line bg-bg" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Progres ${pct}%`}>
          <div className="h-full bg-mint transition-all" style={{ width: `${pct}%` }} />
        </div>
        <div className="mt-1.5 flex justify-between text-sm">
          <span><b><Rp value={savedAmount(goal)} /></b> <span className="text-muted">terkumpul</span></span>
          <span className="font-bold">{pct}%</span>
        </div>
        <div className="text-sm text-muted">dari <Rp value={totalTarget(goal)} />{goal.extras.length > 0 && ` (termasuk ${goal.extras.length} rincian tambahan)`}</div>
      </div>

      {isGroup && memberTotals.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {memberTotals.map((m) => (
            <span key={m.name} className="rounded-lg border border-line bg-bg px-2 py-0.5 text-xs font-semibold">
              {m.name}: <b><Rp value={m.total} /></b>
            </span>
          ))}
        </div>
      )}

      {!done && (
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          <span className="rounded-full border-2 border-line px-2.5 py-1"><Rp value={n.perDay} />/hari</span>
          <span className="rounded-full border-2 border-line px-2.5 py-1"><Rp value={n.perMonth} />/bulan</span>
        </div>
      )}

      {!done && pace.status !== "notstarted" && (
        <p className={`rounded-xl border-2 border-line px-3 py-2 text-sm font-semibold ${pace.status === "behind" || pace.status === "overdue" ? "bg-pink/20" : "bg-mint/20"}`}>
          {pace.status === "ontrack" && "✅ Sesuai rencana. Pertahankan!"}
          {pace.status === "ahead" && <>🚀 Lebih cepat <Rp value={pace.diff} /> dari rencana.</>}
          {pace.status === "behind" && <>⏳ Tertinggal <Rp value={-pace.diff} /> dari rencana.{pace.catchUp > pace.planned && <> Naikkan setoran jadi <Rp value={pace.catchUp} /> per {unit} supaya tetap tepat waktu.</>}</>}
          {pace.status === "overdue" && "⚠️ Sudah lewat tanggal target. Atur ulang tanggalnya lewat tombol edit."}
        </p>
      )}

      {goal.productUrl ? (
        <a href={goal.productUrl} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 text-sm font-bold underline">
          🔗 Lihat produk <span className="font-normal text-muted">({hostOf(goal.productUrl)})</span>
        </a>
      ) : (
        isOwner && <button type="button" onClick={onEdit} className="inline-flex w-fit text-sm font-semibold text-muted underline">🔗 Tambah link produk</button>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer font-semibold">Rincian & riwayat setoran</summary>
        <ul className="mt-2 space-y-1">
          <li className="flex justify-between"><span>Nominal utama</span><Rp value={goal.mainAmount} /></li>
          {goal.extras.map((x) => <li key={x.id} className="flex justify-between"><span>{x.label}</span><Rp value={x.amount} /></li>)}
          {goal.initialBalance > 0 && <li className="flex justify-between text-muted"><span>Saldo awal</span><Rp value={goal.initialBalance} /></li>}
        </ul>
        <ul className="mt-3 space-y-1.5 border-t-2 border-dashed border-line pt-2">
          {goal.deposits.length === 0 && <li className="text-muted">Belum ada setoran. Yuk mulai!</li>}
          {[...goal.deposits].sort((a, b) => b.date.localeCompare(a.date)).map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <span>{fmtDate(d.date, { day: "numeric", month: "short", year: "numeric" })}</span>
                {isGroup && d.contributorName && (
                  <span className="ml-1.5 rounded bg-mango/60 px-1.5 py-0.5 text-xs font-bold text-[#16132e]">
                    {d.contributorName}
                  </span>
                )}
              </div>
              <span className="flex shrink-0 items-center gap-2">
                <b><Rp value={d.amount} /></b>
                {(isOwner || d.contributorId === currentUserId) && (
                  <button className="text-muted hover:text-pink" aria-label="Hapus setoran" onClick={() => onRemoveDeposit(d.id)}>✕</button>
                )}
              </span>
            </li>
          ))}
        </ul>
      </details>

      <footer className="mt-auto flex flex-wrap gap-2">
        {done && onPurchase && isOwner ? (
          <button className="btn btn-primary flex-1" onClick={onPurchase}>✅ Tandai sudah dibeli</button>
        ) : (
          <button className="btn btn-primary flex-1" onClick={onDeposit}>+ Catat Tabungan</button>
        )}
        {isGroup && isOwner && onInvite && (
          <button className="btn bg-mango text-[#16132e]" onClick={onInvite} aria-label="Ajak teman">👥</button>
        )}
        {isOwner && <button className="btn" onClick={onEdit} aria-label="Edit impian">✏️</button>}
        {isOwner && <button className="btn" onClick={onDelete} aria-label="Hapus impian">🗑</button>}
      </footer>
    </article>
  );
}
