import { supabase } from "./supabase";
import type { Deposit, Goal, GoalMember, UserProfile } from "@/types";

function formatSupabaseError(error: any): Error {
  if (!error) return new Error("Terjadi kesalahan tidak dikenal pada server.");
  if (error instanceof Error) return error;
  const parts = [error.message, error.details, error.hint, error.code ? `(Kode: ${error.code})` : ""].filter(Boolean);
  return new Error(parts.length > 0 ? parts.join(" — ") : JSON.stringify(error));
}

export const groupRepository = {
  async getCurrentUser(): Promise<UserProfile | null> {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    const rawUsername = (
      user.user_metadata?.username ||
      user.user_metadata?.full_name ||
      user.email?.split("@")[0] ||
      "user"
    ).trim().toLowerCase();

    const fallbackName = user.user_metadata?.full_name || rawUsername;

    await supabase.from("profiles").upsert(
      {
        id: user.id,
        email: user.email ?? "",
        full_name: fallbackName,
        username: rawUsername,
      },
      { onConflict: "id" }
    );

    const { data } = await supabase
      .from("profiles")
      .select("id, email, full_name, username")
      .eq("id", user.id)
      .single();

    return data ?? { id: user.id, email: user.email ?? "", full_name: fallbackName, username: rawUsername };
  },

  async findUserByUsername(username: string): Promise<UserProfile | null> {
    const clean = username.trim().replace(/^@/, "");
    if (!clean) return null;

    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, full_name, username")
      .ilike("username", clean)
      .single();

    if (error || !data) return null;
    return data;
  },

  async saveGroupGoal(goal: Goal, ownerId: string) {
    const { data: { user } } = await supabase.auth.getUser();
    if (user && user.id === ownerId) {
      const uname = (
        user.user_metadata?.username ||
        user.user_metadata?.full_name ||
        user.email?.split("@")[0] ||
        "user"
      ).trim().toLowerCase();

      await supabase.from("profiles").upsert(
        {
          id: user.id,
          email: user.email ?? "",
          full_name: user.user_metadata?.full_name || uname,
          username: uname,
        },
        { onConflict: "id" }
      );
    }

    const { error } = await supabase.from("goals").upsert({
      id: goal.id,
      user_id: ownerId,
      title: goal.title,
      category: goal.category,
      url: goal.productUrl ?? null,
      image_url: goal.imageUrl ?? null,
      target_amount: goal.mainAmount,
      extra_cost: goal.extras.reduce((s, x) => s + x.amount, 0),
      target_date: goal.targetDate,
      type: "group",
      note_meta: JSON.stringify({
        extras: goal.extras,
        startDate: goal.startDate,
        initialBalance: goal.initialBalance,
        frequency: goal.frequency,
        purchasedAt: goal.purchasedAt,
      }),
    });
    if (error) throw formatSupabaseError(error);
  },

  async deleteGroupGoal(goalId: string) {
    const { error } = await supabase.from("goals").delete().eq("id", goalId);
    if (error) throw formatSupabaseError(error);
  },

  async loadGroupGoals(userId: string): Promise<Goal[]> {
    const { data: owned, error: errOwned } = await supabase
      .from("goals")
      .select("*, owner:profiles!goals_user_id_fkey(id, email, full_name, username)")
      .eq("user_id", userId)
      .eq("type", "group");

    if (errOwned) throw formatSupabaseError(errOwned);

    const { data: joinedRows, error: errJoined } = await supabase
      .from("goal_members")
      .select("goal:goals(*, owner:profiles!goals_user_id_fkey(id, email, full_name, username))")
      .eq("user_id", userId)
      .eq("status", "accepted");

    if (errJoined) throw formatSupabaseError(errJoined);

    const joined = (joinedRows ?? [])
      .map((r: any) => r.goal)
      .filter((g: any) => g && g.user_id !== userId);

    const rawGoals = [...(owned ?? []), ...joined];
    const result: Goal[] = [];

    for (const row of rawGoals) {
      const [{ data: deps }, { data: mems }] = await Promise.all([
        supabase
          .from("deposits")
          .select(`
            id, amount, note, created_at, contributor_id,
            contributor:profiles!deposits_contributor_id_fkey(full_name, username, email),
            recorder:profiles!deposits_recorded_by_fkey(full_name, username, email)
          `)
          .eq("goal_id", row.id)
          .order("created_at", { ascending: true }),
        supabase
          .from("goal_members")
          .select("*, profile:profiles!goal_members_user_id_fkey(id, email, full_name, username)")
          .eq("goal_id", row.id),
      ]);

      let meta: any = {};
      try {
        if (row.note_meta) meta = JSON.parse(row.note_meta);
      } catch {}

      const deposits: Deposit[] = (deps ?? []).map((d: any) => ({
        id: d.id,
        amount: Number(d.amount),
        date: d.note || d.created_at?.slice(0, 10),
        contributorId: d.contributor_id,
        contributorName: d.contributor?.username || d.contributor?.full_name || "Anggota",
        recordedByName: d.recorder?.username || d.recorder?.full_name,
      }));

      result.push({
        id: row.id,
        title: row.title,
        category: row.category || "lainnya",
        mainAmount: Number(row.target_amount),
        extras: meta.extras ?? [],
        startDate: meta.startDate ?? row.created_at?.slice(0, 10),
        targetDate: row.target_date,
        initialBalance: meta.initialBalance ?? 0,
        frequency: meta.frequency ?? "bulanan",
        deposits,
        createdAt: row.created_at,
        purchasedAt: meta.purchasedAt,
        productUrl: row.url ?? undefined,
        imageUrl: row.image_url ?? undefined,
        type: "group",
        ownerId: row.user_id,
        ownerName: row.owner?.username || row.owner?.full_name || "Pembuat Grup",
        members: (mems as unknown as GoalMember[]) ?? [],
      });
    }

    return result;
  },

  async inviteMember(goalId: string, inviteeId: string, inviterId: string) {
    const { error } = await supabase.from("goal_members").insert({
      goal_id: goalId,
      user_id: inviteeId,
      invited_by: inviterId,
      role: "member",
      status: "pending",
    });
    if (error) {
      if (error.code === "23505") throw new Error("Username ini sudah pernah diajak ke wishlist grup ini.");
      throw formatSupabaseError(error);
    }
  },

  async getPendingInvitations(userId: string): Promise<GoalMember[]> {
    const { data, error } = await supabase
      .from("goal_members")
      .select(`
        *,
        goal:goals(id, title),
        inviter:profiles!goal_members_invited_by_fkey(id, email, full_name, username)
      `)
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });
    if (error) throw formatSupabaseError(error);
    return (data as unknown as GoalMember[]) ?? [];
  },

  async respondToInvitation(memberId: string, decision: "accepted" | "declined") {
    const { error } = await supabase
      .from("goal_members")
      .update({ status: decision })
      .eq("id", memberId);
    if (error) throw formatSupabaseError(error);
  },

  async addGroupDeposit(params: {
    goalId: string;
    amount: number;
    date: string;
    contributorId: string;
    recordedBy: string;
  }) {
    const { error } = await supabase.from("deposits").insert({
      goal_id: params.goalId,
      amount: params.amount,
      note: params.date,
      contributor_id: params.contributorId,
      recorded_by: params.recordedBy,
    });
    if (error) throw formatSupabaseError(error);
  },

  async removeGroupDeposit(depositId: string) {
    const { error } = await supabase.from("deposits").delete().eq("id", depositId);
    if (error) throw formatSupabaseError(error);
  },
};
