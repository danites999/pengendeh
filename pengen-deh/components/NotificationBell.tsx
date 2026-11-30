"use client";
import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { groupRepository } from "@/lib/groupRepository";
import type { GoalMember } from "@/types";

interface Props {
  currentUserId: string;
  onAccepted: () => void;
}

export default function NotificationBell({ currentUserId, onAccepted }: Props) {
  const [invites, setInvites] = useState<GoalMember[]>([]);
  const [open, setOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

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

  async function respond(id: string, decision: "accepted" | "declined") {
    setBusyId(id);
    try {
      await groupRepository.respondToInvitation(id, decision);
      setInvites((prev) => prev.filter((x) => x.id !== id));
      if (decision === "accepted") onAccepted();
    } catch {
      alert("Gagal memproses ajakan.");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        className="btn relative"
        onClick={() => setOpen((v) => !v)}
        aria-label="Notifikasi ajakan wishlist grup"
      >
        🔔
        {invites.length > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full border-2 border-line bg-pink text-xs font-extrabold text-white">
            {invites.length}
          </span>
        )}
      </button>

      {open && (
        <div className="card absolute right-0 z-50 mt-2 w-80 overflow-hidden bg-surface p-0 sm:w-96">
          <div className="flex items-center justify-between border-b-2 border-line bg-mango px-4 py-2.5 text-[#16132e]">
            <span className="font-display text-sm font-extrabold">👥 Ajakan Wishlist Grup</span>
            <span className="text-xs font-bold">{invites.length} baru</span>
          </div>

          <div className="max-h-80 divide-y-2 divide-dashed divide-line overflow-y-auto">
            {invites.length === 0 ? (
              <p className="p-5 text-center text-sm text-muted">Belum ada ajakan wishlist grup.</p>
            ) : (
              invites.map((inv) => (
                <div key={inv.id} className="space-y-3 p-4">
                  <p className="text-sm leading-snug">
                    <b>@{inv.inviter?.username || inv.inviter?.full_name || "seseorang"}</b> mengajak kamu nabung bareng di wishlist grup{" "}
                    <b className="underline">"{inv.goal?.title || "Wishlist Grup"}"</b>
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      disabled={busyId === inv.id}
                      onClick={() => void respond(inv.id, "accepted")}
                      className="btn btn-primary flex-1 !py-1.5 text-xs"
                    >
                      ✅ Terima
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
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
