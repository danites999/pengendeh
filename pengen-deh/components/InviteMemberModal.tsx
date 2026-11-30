'use client';

import React, { useEffect, useState } from 'react';
import { UserPlus, X, Clock, CheckCircle2, XCircle } from 'lucide-react';
import { groupRepository } from '@/lib/groupRepository';
import { GoalMember } from '@/types';

interface InviteMemberModalProps {
  goalId: string;
  goalTitle: string;
  currentUserId: string;
  isOpen: boolean;
  onClose: () => void;
}

export default function InviteMemberModal({
  goalId,
  goalTitle,
  currentUserId,
  isOpen,
  onClose,
}: InviteMemberModalProps) {
  const [email, setEmail] = useState('');
  const [members, setMembers] = useState<GoalMember[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);

  const loadMembers = async () => {
    try {
      const data = await groupRepository.getGroupMembers(goalId);
      setMembers(data);
    } catch (err) {
      console.error(err);
    }
  };

  useEffect(() => {
    if (isOpen && goalId) {
      loadMembers();
      setFeedback(null);
      setEmail('');
    }
  }, [isOpen, goalId]);

  if (!isOpen) return null;

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!email.trim()) return;

    setSubmitting(true);
    try {
      const targetUser = await groupRepository.findUserByEmail(email);
      if (!targetUser) {
        setFeedback({ type: 'error', text: 'Email tidak ditemukan. Pastikan teman sudah login di Pengen Deh.' });
        return;
      }
      if (targetUser.id === currentUserId) {
        setFeedback({ type: 'error', text: 'Kamu adalah pembuat wishlist grup ini.' });
        return;
      }

      await groupRepository.inviteMember(goalId, targetUser.id, currentUserId);
      setFeedback({ type: 'success', text: `Ajakan terkirim ke ${targetUser.full_name || targetUser.email}!` });
      setEmail('');
      loadMembers();
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'Gagal mengirim undangan.' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-xl space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="font-bold text-base">Tambah Anggota Grup</h3>
            <p className="text-xs text-slate-500 truncate max-w-[280px]">{goalTitle}</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleInvite} className="flex gap-2">
          <input
            type="email"
            required
            placeholder="Email teman yang ingin diajak..."
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="flex-1 rounded-xl border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
          />
          <button
            type="submit"
            disabled={submitting}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
          >
            <UserPlus className="w-4 h-4" />
            Ajak
          </button>
        </form>

        {feedback && (
          <p className={`text-xs ${feedback.type === 'error' ? 'text-rose-500' : 'text-emerald-500'}`}>
            {feedback.text}
          </p>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
          <p className="text-xs font-semibold text-slate-500 mb-2">Status Undangan ({members.length})</p>
          <div className="space-y-2 max-h-48 overflow-y-auto">
            {members.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada anggota lain yang diajak.</p>
            ) : (
              members.map((m) => (
                <div key={m.id} className="flex items-center justify-between text-sm py-1">
                  <div>
                    <p className="font-medium text-xs">{m.profile?.full_name || 'User'}</p>
                    <p className="text-[11px] text-slate-400">{m.profile?.email}</p>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800">
                    {m.status === 'accepted' && (
                      <>
                        <CheckCircle2 className="w-3 h-3 text-emerald-500" /> Bergabung
                      </>
                    )}
                    {m.status === 'pending' && (
                      <>
                        <Clock className="w-3 h-3 text-amber-500" /> Menunggu
                      </>
                    )}
                    {m.status === 'declined' && (
                      <>
                        <XCircle className="w-3 h-3 text-rose-500" /> Menolak
                      </>
                    )}
                  </span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
