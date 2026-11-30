"use client";
import { useState } from "react";
import type { Deposit, Goal } from "@/types";
import { calcNeeds, fmtDate, remaining, todayISO, uid } from "@/lib/calculator";
import { Field, Modal, NumInput } from "./ui";
import { Rp } from "./Privacy";

interface Props {
  goal: Goal;
  currentUserId?: string;
  currentUserName?: string;
  onSave: (d: Deposit) => void;
  onClose: () => void;
}

export default function DepositModal({ goal, currentUserId, currentUserName, onSave, onClose }: Props) {
  const today = todayISO();
  const from = goal.startDate > today ? goal.startDate : today;
  const n = calcNeeds(remaining(goal), from, goal.targetDate);
  const suggested = goal.frequency === "harian" ? n.perDay : goal.frequency === "mingguan" ? n.perWeek : n.perMonth;

  const isGroup = goal.type === "group";
  const isOwner = isGroup && !!currentUserId && goal.ownerId === currentUserId;
  const acceptedMembers = (goal.members ?? []).filter((m) => m.status === "accepted" && m.user_id !== currentUserId);

  const [amount, setAmount] = useState(suggested);
  const [date, setDate] = useState(today);
  const [contributorId, setContributorId] = useState(currentUserId ?? "");
  const [error, setError] = useState("");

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
    });
  }

  return (
    <Modal title="Catat Tabungan" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          {goal.title} · sisa <b className="text-ink"><Rp value={remaining(goal)} /></b>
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
        <p className="text-xs text-muted">Dicatat untuk {fmtDate(date || today)}.</p>
        <div className="flex justify-end gap-2">
          <button className="btn" onClick={onClose}>Batal</button>
          <button className="btn btn-primary" onClick={submit}>Simpan tabungan</button>
        </div>
      </div>
    </Modal>
  );
}
