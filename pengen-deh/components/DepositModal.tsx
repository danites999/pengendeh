"use client";
import { useEffect, useState } from "react";
import type { Deposit, Goal } from "@/types";
import { calcNeeds, fmtDate, remaining, todayISO, totalTarget, uid } from "@/lib/calculator";
import { Field, Modal, NumInput } from "./ui";
import { Rp } from "./Privacy";

interface Props {
  goal: Goal;
  currentUserId?: string;
  currentUserName?: string;
  onSave: (d: Deposit) => void;
  onClose: () => void;
}

const QUICK_METHODS = ["Transfer Bank", "QRIS / E-Wallet", "Cash / Tunai"];

export default function DepositModal({ goal, currentUserId, currentUserName, onSave, onClose }: Props) {
  const today = todayISO();
  const from = goal.startDate > today ? goal.startDate : today;

  const isGroup = goal.type === "group";
  const isOwner = isGroup && !!currentUserId && goal.ownerId === currentUserId;
  const acceptedMembers = (goal.members ?? []).filter((m) => m.status === "accepted" && m.user_id !== goal.ownerId);
  const participantCount = 1 + acceptedMembers.length;

  const [contributorId, setContributorId] = useState(currentUserId ?? "");

  function getSuggestedForUser(targetUserId: string): number {
    if (!isGroup) {
      const n = calcNeeds(remaining(goal), from, goal.targetDate);
      return goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;
    }

    const sharePct =
      goal.splitMode === "custom" && goal.customSplits && typeof goal.customSplits[targetUserId] === "number"
        ? goal.customSplits[targetUserId]
        : 100 / Math.max(1, participantCount);

    const targetShare = Math.round(totalTarget(goal) * (sharePct / 100));
    const savedByUser = goal.deposits
      .filter((d) => d.contributorId === targetUserId || (!d.contributorId && targetUserId === goal.ownerId))
      .reduce((s, d) => s + d.amount, 0);
    const remShare = Math.max(0, targetShare - savedByUser);

    const n = calcNeeds(remShare, from, goal.targetDate);
    return goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;
  }

  const [amount, setAmount] = useState(() => getSuggestedForUser(currentUserId ?? ""));
  const [date, setDate] = useState(today);
  const [method, setMethod] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    setAmount(getSuggestedForUser(contributorId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contributorId]);

  function submit() {
    if (amount <= 0) return setError("Nominal tabungan harus lebih dari Rp 0.");
    if (!date) return setError("Pilih tanggal setoran.");

    let contributorName = currentUserName || "Saya";
    if (isOwner && contributorId !== currentUserId) {
      const found = acceptedMembers.find((m) => m.user_id === contributorId);
      contributorName = found?.profile?.username || found?.profile?.full_name || "Anggota";
    }

    onSave({
      id: uid(),
      date,
      amount,
      contributorId: isGroup ? (isOwner ? contributorId : currentUserId) : undefined,
      contributorName: isGroup ? contributorName : undefined,
      method: method.trim() || undefined,
      verified: isOwner ? true : false,
    });
  }

  return (
    <Modal title="Catat Tabungan" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          {goal.title} · sisa {isGroup ? "grup" : "target"}{" "}
          <b className="text-ink"><Rp value={remaining(goal)} /></b>
        </p>

        {isOwner && (
          <Field label="Siapa yang menabung? (Khusus Pembuat Grup)">
            <select
              className="input"
              value={contributorId}
              onChange={(e) => setContributorId(e.target.value)}
            >
              <option value={currentUserId}>@{currentUserName || "Saya sendiri"} (Pembuat Grup)</option>
              {acceptedMembers.map((m) => (
                <option key={m.user_id} value={m.user_id}>
                  @{m.profile?.username || m.profile?.full_name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <Field label="Nominal yang disisihkan" error={error}>
          <NumInput value={amount} onChange={(v) => { setAmount(v); setError(""); }} />
        </Field>

        <Field label="Tanggal">
          <input type="date" className="input" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>

        <Field label="Metode / Catatan Singkat (Opsional)">
          <input
            type="text"
            className="input"
            placeholder="Mis. Transfer SeaBank, QRIS, Cash…"
            value={method}
            onChange={(e) => setMethod(e.target.value)}
          />
          <div className="mt-1.5 flex flex-wrap gap-1.5">
            {QUICK_METHODS.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMethod(m)}
                className={`rounded-full border border-line px-2.5 py-0.5 text-[11px] font-bold ${
                  method === m ? "bg-ink text-bg" : "bg-bg hover:bg-mango/30"
                }`}
              >
                {m}
              </button>
            ))}
          </div>
        </Field>

        <p className="text-xs text-muted">Dicatat untuk {fmtDate(date || today)}.</p>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn btn-primary" onClick={submit}>Simpan tabungan</button>
        </div>
      </div>
    </Modal>
  );
}
