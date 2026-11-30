import { supabase } from './supabase';
import { GoalMember, GroupDepositInput, UserProfile } from '@/types';

export const groupRepository = {
  // Cari user terdaftar berdasarkan email
  async findUserByEmail(email: string): Promise<UserProfile | null> {
    const { data, error } = await supabase
      .from('profiles')
      .select('id, email, full_name')
      .ilike('email', email.trim())
      .single();

    if (error || !data) return null;
    return data;
  },

  // Kirim undangan wishlist grup ke user lain
  async inviteMember(goalId: string, inviteeId: string, inviterId: string) {
    const { data, error } = await supabase
      .from('goal_members')
      .insert({
        goal_id: goalId,
        user_id: inviteeId,
        invited_by: inviterId,
        role: 'member',
        status: 'pending',
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('User ini sudah pernah diundang ke wishlist grup ini.');
      }
      throw error;
    }
    return data;
  },

  // Ambil daftar undangan masuk (status = pending) untuk notifikasi lonceng
  async getPendingInvitations(userId: string): Promise<GoalMember[]> {
    const { data, error } = await supabase
      .from('goal_members')
      .select(`
        *,
        goal:goals (id, title, target_amount),
        inviter:profiles!goal_members_invited_by_fkey (id, email, full_name)
      `)
      .eq('user_id', userId)
      .eq('status', 'pending')
      .order('created_at', { ascending: false });

    if (error) throw error;
    return (data as unknown as GoalMember[]) || [];
  },

  // Terima atau tolak ajakan wishlist grup
  async respondToInvitation(memberRecordId: string, decision: 'accepted' | 'declined') {
    const { error } = await supabase
      .from('goal_members')
      .update({ status: decision })
      .eq('id', memberRecordId);

    if (error) throw error;
  },

  // Ambil semua anggota dalam 1 wishlist grup
  async getGroupMembers(goalId: string): Promise<GoalMember[]> {
    const { data, error } = await supabase
      .from('goal_members')
      .select(`
        *,
        profile:profiles!goal_members_user_id_fkey (id, email, full_name)
      `)
      .eq('goal_id', goalId)
      .order('created_at', { ascending: true });

    if (error) throw error;
    return (data as unknown as GoalMember[]) || [];
  },

  // Ambil semua wishlist grup milik user (buatan sendiri + yang diterima)
  async getGroupGoals(userId: string) {
    const { data: ownedGoals, error: err1 } = await supabase
      .from('goals')
      .select('*')
      .eq('user_id', userId)
      .eq('type', 'group');

    if (err1) throw err1;

    const { data: memberships, error: err2 } = await supabase
      .from('goal_members')
      .select('goal:goals(*)')
      .eq('user_id', userId)
      .eq('status', 'accepted');

    if (err2) throw err2;

    const joinedGoals = (memberships || [])
      .map((m: any) => m.goal)
      .filter((g: any) => g && g.user_id !== userId);

    return [...(ownedGoals || []), ...joinedGoals];
  },

  // Catat setoran tabungan di wishlist grup
  async addGroupDeposit(input: GroupDepositInput) {
    const { data, error } = await supabase
      .from('deposits')
      .insert({
        goal_id: input.goalId,
        amount: input.amount,
        note: input.note || '',
        contributor_id: input.contributorId,
        recorded_by: input.recordedBy,
        created_at: new Date().toISOString(),
      })
      .select()
      .single();

    if (error) throw error;
    return data;
  },

  // Ambil riwayat setoran beserta nama penyetor & pencatat
  async getGroupDeposits(goalId: string) {
    const { data, error } = await supabase
      .from('deposits')
      .select(`
        *,
        contributor:profiles!deposits_contributor_id_fkey (id, full_name, email),
        recorder:profiles!deposits_recorded_by_fkey (id, full_name, email)
      `)
      .eq('goal_id', goalId)
      .order('created_at', { ascending: false });

    if (error) throw error;
    return data || [];
  },
};
