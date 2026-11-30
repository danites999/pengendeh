"use client";
import { useEffect, useMemo, useState } from "react";
import type { Goal, SplitMode } from "@/types";
import { groupRepository } from "@/lib/groupRepository";
import { totalTarget } from "@/lib/calculator";
import { Field, Modal } from "./ui";
import { Rp } from "./Privacy";

interface Props {
  goal: Goal;
  currentUserId: string;
  onInvited: () => void;
  onClose: () => void;
}

export default function InviteMemberModal({ goal, currentUserId, onInvited, onClose }: Props) {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [savingSplit, setSavingSplit] = useState(false);
  const [msg, setMsg] = useState<{ err?: boolean; text: string } | null>(null);
  const [splitMsg, setSplitMsg] = useState<{ err?: boolean; text: string } | null>(null);

  const members = goal.members ?? [];
  const acceptedMembers = useMemo(
    () => members.filter((m) => m.status === "accepted" && m.user_id !== currentUserId),
    [members, currentUserId]
  );

  // Daftar seluruh peserta aktif (Pembuat + Anggota yang sudah diterima)
  const activeParticipants = useMemo(() => {
    return [
      { userId: currentUserId, username: goal.ownerName || "Saya", isOwner: true },
      ...acceptedMembers.map((m) => ({
        userId: m.user_id,
        username: m.profile?.username || m.profile?.full_name || "Anggota",
        isOwner: false,
      })),
    ];
  }, [currentUserId, goal.ownerName, acceptedMembers]);

  const [splitMode, setSplitMode] = useState<SplitMode>(goal.splitMode ?? "equal");
  const [splits, setSplits] = useState<Record<string, number>>(() => {
    const initial: Record<string, number> = {};
    const count = activeParticipants.length;
    const even = Math.floor(100 / count);
    activeParticipants.forEach((p, idx) => {
      if (goal.customSplits && typeof goal.customSplits[p.userId] === "number") {
        initial[p.userId] = goal.customSplits[p.userId];
      } else {
        initial[p.userId] = idx === 0 ? 100 - even * (count - 1) : even;
      }
    });
    return initial;
  });

  // Sinkronkan jika ada anggota baru yang bergabung
  useEffect(() => {
    setSplits((prev) => {
      const next: Record<string, number> = {};
      const count = activeParticipants.length;
      const even = Math.floor(100 / count);
      activeParticipants.forEach((p, idx) => {
        if (typeof prev[p.userId] === "number") {
          next[p.userId] = prev[p.userId];
        } else if (goal.customSplits && typeof goal.customSplits[p.userId] === "number") {
          next[p.userId] = goal.customSplits[p.userId];
        } else {
          next[p.userId] = idx === 0 ? 100 - even * (count - 1) : even;
        }
      });
      return next;
    });
  }, [activeParticipants, goal.customSplits]);

  const totalPct = activeParticipants.reduce((sum, p) => sum + (Number(splits[p.userId]) || 0), 0);
  const targetAll = totalTarget(goal);

  function resetEvenSplit() {
    const count = activeParticipants.length;
    const even = Math.floor(100 / count);
    const next: Record<string, number> = {};
    activeParticipants.forEach((p, idx) => {
      next[p.userId] = idx === 0 ? 100 - even * (count - 1) : even;
    });
    setSplits(next);
    setSplitMsg(null);
  }

  async function handleInvite(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    if (!username.trim()) return;

    setLoading(true);
    try {
      const target = await groupRepository.findUserByUsername(username);
      if (!target) {
        setMsg({ err: true, text: "Username tidak ditemukan. Pastikan temanmu sudah mendaftar di Pengen Deh." });
        return;
      }
      if (target.id === currentUserId) {
        setMsg({ err: true, text: "Kamu adalah pembuat wishlist grup ini." });
        return;
      }

      await groupRepository.inviteMember(goal.id, target.id, currentUserId);
      setMsg({ text: `Ajakan terkirim ke @${target.username || target.full_name}! 🎉` });
      setUsername("");
      onInvited();
    } catch (err) {
      setMsg({ err: true, text: err instanceof Error ? err.message : "Gagal mengajak user." });
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveSplit() {
    setSplitMsg(null);
    if (splitMode === "custom" && Math.round(totalPct) !== 100) {
      setSplitMsg({ err: true, text: `Total persentase harus 100% (sekarang ${totalPct}%).` });
      return;
    }

    setSavingSplit(true);
    try {
      await groupRepository.saveGroupGoal(
        {
          ...goal,
          splitMode,
          customSplits: splitMode === "custom" ? splits : {},
        },
        currentUserId
      );
      setSplitMsg({ text: "Pengaturan pembagian tabungan berhasil disimpan! ✅" });
      onInvited();
    } catch (err) {
      setSplitMsg({ err: true, text: err instanceof Error ? err.message : "Gagal menyimpan pembagian." });
    } finally {
      setSavingSplit(false);
    }
  }

  return (
    <Modal title="Anggota & Porsi Nabung Grup" onClose={onClose}>
      <div className="space-y-5">
        <p className="text-sm text-muted">
          Wishlist Grup: <b className="text-ink">{goal.title}</b> · Target <b className="text-ink"><Rp value={targetAll} /></b>
        </p>

        {/* Bagian 1: Undang Teman */}
        <form onSubmit={(e) => void handleInvite(e)} className="space-y-2">
          <Field label="Ajak teman pakai username" error={msg?.err ? msg.text : undefined}>
            <div className="flex gap-2">
              <input
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                className="input flex-1"
                placeholder="mis. budi123"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
              />
              <button type="submit" disabled={loading} className="btn btn-primary shrink-0">
                {loading ? "Mengirim…" : "+ Ajak"}
              </button>
            </div>
          </Field>
          {msg && !msg.err && <p className="text-sm font-bold text-mint">{msg.text}</p>}
        </form>

        {/* Status Undangan */}
        <div className="border-t-2 border-dashed border-line pt-3">
          <div className="mb-2 text-sm font-bold">Status Anggota ({members.length + 1} orang)</div>
          <ul className="space-y-1.5 text-sm">
            <li className="flex items-center justify-between rounded-xl border-2 border-line bg-bg px-3 py-1.5">
              <span className="font-bold">@{goal.ownerName || "Saya"}</span>
              <span className="rounded-full border border-line bg-mango px-2 py-0.5 text-[11px] font-extrabold text-[#16132e]">
                👑 Pembuat
              </span>
            </li>
            {members.map((m) => (
              <li key={m.id} className="flex items-center justify-between rounded-xl border-2 border-line px-3 py-1.5">
                <span className="font-bold">@{m.profile?.username || m.profile?.full_name || "user"}</span>
                <span
                  className={`rounded-full border border-line px-2 py-0.5 text-[11px] font-bold ${
                    m.status === "accepted"
                      ? "bg-mint text-[#16132e]"
                      : m.status === "declined"
                      ? "bg-pink text-white"
                      : "bg-mango text-[#16132e]"
                  }`}
                >
                  {m.status === "accepted" ? "✅ Bergabung" : m.status === "declined" ? "✕ Ditolak" : "⏳ Menunggu"}
                </span>
              </li>
            ))}
          </ul>
        </div>

        {/* Bagian 2: Pengaturan Porsi Pembagian Nabung */}
        <div className="space-y-3 border-t-2 border-dashed border-line pt-3">
          <div className="text-sm font-bold">Pembagian Beban Tabungan</div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setSplitMode("equal");
                setSplitMsg(null);
              }}
              className={`rounded-xl border-2 border-line px-3 py-2 text-xs font-extrabold transition ${
                splitMode === "equal" ? "bg-ink text-bg" : "bg-surface hover:bg-mango/30"
              }`}
            >
              ⚖️ Bagi Rata ({activeParticipants.length} orang)
            </button>
            <button
              type="button"
              onClick={() => {
                setSplitMode("custom");
                setSplitMsg(null);
              }}
              className={`rounded-xl border-2 border-line px-3 py-2 text-xs font-extrabold transition ${
                splitMode === "custom" ? "bg-mint text-[#16132e]" : "bg-surface hover:bg-mango/30"
              }`}
            >
              🎛️ Atur Persentase (%)
            </button>
          </div>

          {splitMode === "equal" ? (
            <div className="rounded-xl border-2 border-line bg-bg p-3 text-xs leading-relaxed">
              Target otomatis dibagi rata ke <b>{activeParticipants.length} anggota aktif</b> (masing-masing{" "}
              <b>{(100 / activeParticipants.length).toFixed(1).replace(/\.0$/, "")}%</b> atau sekitar{" "}
              <b><Rp value={Math.round(targetAll / activeParticipants.length)} /></b>).
            </div>
          ) : (
            <div className="space-y-2.5 rounded-xl border-2 border-line bg-bg p-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold">Atur % masing-masing anggota:</span>
                <button type="button" onClick={resetEvenSplit} className="font-bold underline hover:text-pink">
                  Reset rata
                </button>
              </div>

              {activeParticipants.map((p) => {
                const pct = splits[p.userId] ?? 0;
                const portion = Math.round(targetAll * (pct / 100));
                return (
                  <div key={p.userId} className="flex items-center justify-between gap-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold">
                        @{p.username} {p.isOwner ? "(Kamu)" : ""}
                      </div>
                      <div className="text-[11px] text-muted">
                        Porsi: <Rp value={portion} />
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <input
                        type="number"
                        min={0}
                        max={100}
                        step="1"
                        value={pct}
                        onChange={(e) => {
                          const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                          setSplits((prev) => ({ ...prev, [p.userId]: val }));
                          setSplitMsg(null);
                        }}
                        className="input w-20 !py-1 text-right font-bold"
                      />
                      <span className="font-extrabold">%</span>
                    </div>
                  </div>
                );
              })}

              <div className="flex items-center justify-between border-t border-dashed border-line pt-2 text-xs font-extrabold">
                <span>Total Persentase</span>
                <span className={Math.round(totalPct) === 100 ? "text-mint" : "text-pink"}>
                  {totalPct}% {Math.round(totalPct) === 100 ? "✅" : "(harus 100%)"}
                </span>
              </div>
            </div>
          )}

          {splitMsg && (
            <p className={`text-xs font-bold ${splitMsg.err ? "text-pink" : "text-mint"}`}>{splitMsg.text}</p>
          )}

          <button
            type="button"
            disabled={savingSplit}
            onClick={() => void handleSaveSplit()}
            className="btn btn-primary w-full !py-2 text-xs"
          >
            {savingSplit ? "Menyimpan..." : "Simpan Pembagian Nabung"}
          </button>
        </div>

        <div className="flex justify-end">
          <button type="button" className="btn" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </Modal>
  );
}
