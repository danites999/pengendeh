export type Category =
  | "traveling"
  | "gadget"
  | "konser"
  | "kendaraan"
  | "darurat"
  | "hobi"
  | "lainnya";

export type Frequency = "harian" | "mingguan" | "bulanan";
export type GoalType = "personal" | "group";
export type InviteStatus = "pending" | "accepted" | "declined";
export type SplitMode = "equal" | "custom";

export interface CostItem {
  id: string;
  label: string;
  amount: number;
}

export interface Deposit {
  id: string;
  date: string;
  amount: number;
  scheduleDate?: string;
  contributorId?: string;
  contributorName?: string;
  recordedByName?: string;
}

export interface UserProfile {
  id: string;
  email: string;
  full_name: string;
  username?: string;
}

export interface GoalMember {
  id: string;
  goal_id: string;
  user_id: string;
  invited_by?: string;
  role: "owner" | "member";
  status: InviteStatus;
  created_at: string;
  profile?: UserProfile;
  inviter?: UserProfile;
  goal?: {
    id: string;
    title: string;
  };
}

export interface Goal {
  id: string;
  title: string;
  category: Category;
  mainAmount: number;
  extras: CostItem[];
  startDate: string;
  targetDate: string;
  initialBalance: number;
  frequency: Frequency;
  deposits: Deposit[];
  createdAt: string;
  purchasedAt?: string;
  productUrl?: string;
  imageUrl?: string;
  isSample?: boolean;
  type?: GoalType;
  ownerId?: string;
  ownerName?: string;
  members?: GoalMember[];
  splitMode?: SplitMode;
  customSplits?: Record<string, number>; // userId -> persentase (0 - 100)
}

export interface AppData {
  version: number;
  goals: Goal[];
  monthlyCapacity?: number;
}
