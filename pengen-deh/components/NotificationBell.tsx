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

  return (
    <div className="relative">
      <button
        type="button"
        className="btn relative"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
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
        <>
          <div
            className="fixed inset-0 z-40 bg-black/25 sm:bg-transparent"
            onClick={() => setOpen(false)}
            aria-hidden
          />

          <div className="card fixed inset-x-4 top-20 z-50 overflow-hidden bg-surface p-0 shadow-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-auto sm:mt-2 sm:w-96">
            <div className="flex items-center justify-between border-b-2 border-line bg-mango px-4 py-2.5 text-[#16132e]">
              <span className="font-display text-sm font-extrabold">👥 Undangan Wishlist Grup</span>
              <div className="flex items-center gap-2">
                <span className="text-xs font-bold">{invites.length} baru</span>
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

            <div className="max-h-[65vh] divide-y-2 divide-dashed divide-line overflow-y-auto sm:max-h-80">
              {invites.length === 0 ? (
                <p className="p-5 text-center text-sm text-muted">Belum ada ajakan wishlist grup.</p>
              ) : (
                invites.map((inv) => {
                  const groupTitle = inv.goal?.title || "Wishlist Grup";
                  const inviterName = inv.inviter?.username || inv.inviter?.full_name || "seseorang";
                  return (
                    <div key={inv.id} className="space-y-3 p-4">
                      <div className="space-y-1">
                        <div className="font-display text-base font-extrabold leading-snug text-ink">
                          🌟 {groupTitle}
                        </div>
                        <p className="text-xs text-muted">
                          Undangan nabung bareng dari <b className="text-ink">@{inviterName}</b>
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
                })
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
