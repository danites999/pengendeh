"use client";
import { useState } from "react";
import type { Goal } from "@/types";
import { groupRepository } from "@/lib/groupRepository";
import { Field, Modal } from "./ui";

interface Props {
  goal: Goal;
  currentUserId: string;
  onInvited: () => void;
  onClose: () => void;
}

export default function InviteMemberModal({ goal, currentUserId, onInvited, onClose }: Props) {
  const [username, setUsername] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ err?: boolean; text: string } | null>(null);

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

  const members = goal.members ?? [];

  return (
    <Modal title="Ajak Teman Nabung Bareng" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-sm text-muted">
          Wishlist Grup: <b className="text-ink">{goal.title}</b>
        </p>

        <form onSubmit={(e) => void handleInvite(e)} className="space-y-3">
          <Field label="Username akun Pengen Deh temanmu" error={msg?.err ? msg.text : undefined}>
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

        <div className="border-t-2 border-dashed border-line pt-3">
          <div className="mb-2 text-sm font-bold">Daftar Anggota ({members.length})</div>
          {members.length === 0 ? (
            <p className="text-sm text-muted">Belum ada teman yang diajak.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between rounded-xl border-2 border-line px-3 py-2">
                  <div>
                    <div className="font-bold">@{m.profile?.username || m.profile?.full_name || "user"}</div>
                  </div>
                  <span
                    className={`rounded-full border-2 border-line px-2.5 py-0.5 text-xs font-bold ${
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
          )}
        </div>

        <div className="flex justify-end">
          <button type="button" className="btn" onClick={onClose}>Tutup</button>
        </div>
      </div>
    </Modal>
  );
}
