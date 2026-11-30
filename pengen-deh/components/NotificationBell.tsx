'use client';

import React, { useEffect, useState } from 'react';
import { Bell, Check, X, Users } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { groupRepository } from '@/lib/groupRepository';
import { GoalMember } from '@/types';

interface NotificationBellProps {
  currentUserId: string;
  onInvitationResponded: () => void;
}

export default function NotificationBell({
  currentUserId,
  onInvitationResponded,
}: NotificationBellProps) {
  const [invites, setInvites] = useState<GoalMember[]>([]);
  const [isOpen, setIsOpen] = useState(false);
  const [loadingId, setLoadingId] = useState<string | null>(null);

  const loadInvites = async () => {
    try {
      const data = await groupRepository.getPendingInvitations(currentUserId);
      setInvites(data);
    } catch (err) {
      console.error('Gagal memuat undangan:', err);
    }
  };

  useEffect(() => {
    if (!currentUserId) return;
    loadInvites();

    const channel = supabase
      .channel(`invites-${currentUserId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'goal_members',
          filter: `user_id=eq.${currentUserId}`,
        },
        () => loadInvites()
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [currentUserId]);

  const handleRespond = async (inviteId: string, decision: 'accepted' | 'declined') => {
    setLoadingId(inviteId);
    try {
      await groupRepository.respondToInvitation(inviteId, decision);
      setInvites((prev) => prev.filter((item) => item.id !== inviteId));
      if (decision === 'accepted') {
        onInvitationResponded();
      }
    } catch {
      alert('Gagal memproses undangan.');
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <div className="relative">
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="relative p-2 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition"
        aria-label="Notifikasi Undangan"
      >
        <Bell className="w-5 h-5 text-slate-700 dark:text-slate-200" />
        {invites.length > 0 && (
          <span className="absolute -top-0.5 -right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-rose-500 text-[10px] font-bold text-white">
            {invites.length}
          </span>
        )}
      </button>

      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-xl z-50 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
            <span className="font-semibold text-sm flex items-center gap-2">
              <Users className="w-4 h-4 text-emerald-500" />
              Ajakan Wishlist Grup
            </span>
            <span className="text-xs text-slate-400">{invites.length} menunggu</span>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
            {invites.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500">
                Belum ada ajakan wishlist grup baru.
              </div>
            ) : (
              invites.map((invite) => (
                <div key={invite.id} className="p-4 space-y-3">
                  <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                    <span className="font-semibold">
                      {invite.inviter?.full_name || invite.inviter?.email || 'Seseorang'}
                    </span>{' '}
                    mengajak kamu bergabung ke wishlist grup{' '}
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      "{invite.goal?.title || 'Wishlist Grup'}"
                    </span>
                  </p>

                  <div className="flex items-center gap-2">
                    <button
                      disabled={loadingId === invite.id}
                      onClick={() => handleRespond(invite.id, 'accepted')}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-medium transition disabled:opacity-50"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Terima
                    </button>
                    <button
                      disabled={loadingId === invite.id}
                      onClick={() => handleRespond(invite.id, 'declined')}
                      className="flex-1 flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-medium transition disabled:opacity-50"
                    >
                      <X className="w-3.5 h-3.5" />
                      Tolak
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
