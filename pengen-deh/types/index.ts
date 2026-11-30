export type GoalType = 'personal' | 'group';
export type InviteStatus = 'pending' | 'accepted' | 'declined';

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
}

export interface GoalMember {
  id: string;
  goal_id: string;
  user_id: string;
  invited_by?: string;
  role: 'owner' | 'member';
  status: InviteStatus;
  created_at: string;
  profile?: UserProfile;
  inviter?: UserProfile;
  goal?: {
    id: string;
    title: string;
    target_amount: number;
  };
}

export interface GroupDepositInput {
  goalId: string;
  amount: number;
  note?: string;
  contributorId: string; // Pemilik uang yang ditabung
  recordedBy: string;    // User yang mencatat ke sistem
}
