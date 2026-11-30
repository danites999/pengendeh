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
      .maybeSingle();

    return data ?? { id: user.id, email: user.email ?? "", full_name: fallbackName, username: rawUsername };
  },

  // Cari user berdasarkan username, full_name, atau bagian depan email
  async findUserByUsername(username: string): Promise<UserProfile | null> {
    const clean = username.trim().replace(/^@/, "").toLowerCase();
    if (!clean) return null;

    const { data, error } = await supabase
      .from("profiles")
      .select("id, email, full_name, username")
      .or(`username.ilike.${clean},full_name.ilike.${clean},email.ilike.${clean}@%`)
      .limit(1)
      .maybeSingle();

    if (error) {
      throw formatSupabaseError(error);
    }
    return data ?? null;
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
      .select("*")
      .eq("user_id", userId)
      .eq("type", "group");

    if (errOwned) throw formatSupabaseError(errOwned);

    const { data: memberRows, error: errJoined } = await supabase
      .from("goal_members")
      .select("goal_id")
      .eq("user_id", userId)
      .eq("status", "accepted");

    if (errJoined) throw formatSupabaseError(errJoined);

    const ownedIds = new Set((owned ?? []).map((g: any) => g.id));
    const joinedIds = (memberRows ?? [])
      .map((r: any) => r.goal_id)
      .filter((id: string) => id && !ownedIds.has(id));

    let joinedGoals: any[] = [];
    if (joinedIds.length > 0) {
      const { data: jData, error: errJGoals } = await supabase
        .from("goals")
        .select("*")
        .in("id", joinedIds);
      if (errJGoals) throw formatSupabaseError(errJGoals);
      joinedGoals = jData ?? [];
    }

    const rawGoals = [...(owned ?? []), ...joinedGoals];
    if (rawGoals.length === 0) return [];

    const allGoalIds = rawGoals.map((g: any) => g.id);

    const [{ data: allDeps, error: errDeps }, { data: allMems, error: errMems }] = await Promise.all([
      supabase
        .from("deposits")
        .select("*")
        .in("goal_id", allGoalIds)
        .order("created_at", { ascending: true }),
      supabase
        .from("goal_members")
        .select("*")
        .in("goal_id", allGoalIds)
        .order("created_at", { ascending: true }),
    ]);

    if (errDeps) throw formatSupabaseError(errDeps);
    if (errMems) throw formatSupabaseError(errMems);

    const userIds = new Set<string>();
    rawGoals.forEach((g: any) => g.user_id && userIds.add(g.user_id));
    (allMems ?? []).forEach((m: any) => m.user_id && userIds.add(m.user_id));
    (allDeps ?? []).forEach((d: any) => {
      if (d.contributor_id) userIds.add(d.contributor_id);
      if (d.recorded_by) userIds.add(d.recorded_by);
    });

    const profileMap = new Map<string, UserProfile>();
    if (userIds.size > 0) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, email, full_name, username")
        .in("id", Array.from(userIds));
      (profs ?? []).forEach((p: any) => profileMap.set(p.id, p));
    }

    return rawGoals.map((row: any) => {
      let meta: any = {};
      try {
        if (row.note_meta) meta = JSON.parse(row.note_meta);
      } catch {}

      const ownerProf = profileMap.get(row.user_id);

      const deposits: Deposit[] = (allDeps ?? [])
        .filter((d: any) => d.goal_id === row.id)
        .map((d: any) => {
          const contrib = d.contributor_id ? profileMap.get(d.contributor_id) : undefined;
          const rec = d.recorded_by ? profileMap.get(d.recorded_by) : undefined;
          return {
            id: d.id,
            amount: Number(d.amount),
            date: d.note || d.created_at?.slice(0, 10),
            contributorId: d.contributor_id,
            contributorName: contrib?.username || contrib?.full_name || "Anggota",
            recordedByName: rec?.username || rec?.full_name,
          };
        });

      const members: GoalMember[] = (allMems ?? [])
        .filter((m: any) => m.goal_id === row.id)
        .map((m: any) => ({
          ...m,
          profile: profileMap.get(m.user_id),
        }));

      return {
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
        type: "group" as const,
        ownerId: row.user_id,
        ownerName: ownerProf?.username || ownerProf?.full_name || "Pembuat Grup",
        members,
      };
    });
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
    const { data: rows, error } = await supabase
      .from("goal_members")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) throw formatSupabaseError(error);
    if (!rows || rows.length === 0) return [];

    const goalIds = Array.from(new Set(rows.map((r: any) => r.goal_id).filter(Boolean)));
    const inviterIds = Array.from(new Set(rows.map((r: any) => r.invited_by).filter(Boolean)));

    const [{ data: goalsData }, { data: invitersData }] = await Promise.all([
      goalIds.length > 0
        ? supabase.from("goals").select("id, title").in("id", goalIds)
        : Promise.resolve({ data: [] }),
      inviterIds.length > 0
        ? supabase.from("profiles").select("id, email, full_name, username").in("id", inviterIds)
        : Promise.resolve({ data: [] }),
    ]);

    const goalMap = new Map<string, any>();
    (goalsData ?? []).forEach((g: any) => goalMap.set(g.id, g));

    const inviterMap = new Map<string, UserProfile>();
    (invitersData ?? []).forEach((p: any) => inviterMap.set(p.id, p));

    return rows.map((r: any) => ({
      ...r,
      goal: goalMap.get(r.goal_id),
      inviter: r.invited_by ? inviterMap.get(r.invited_by) : undefined,
    }));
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
};import { supabase } from "./supabase";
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
      .select("*")
      .eq("user_id", userId)
      .eq("type", "group");

    if (errOwned) throw formatSupabaseError(errOwned);

    const { data: memberRows, error: errJoined } = await supabase
      .from("goal_members")
      .select("goal_id")
      .eq("user_id", userId)
      .eq("status", "accepted");

    if (errJoined) throw formatSupabaseError(errJoined);

    const ownedIds = new Set((owned ?? []).map((g: any) => g.id));
    const joinedIds = (memberRows ?? [])
      .map((r: any) => r.goal_id)
      .filter((id: string) => id && !ownedIds.has(id));

    let joinedGoals: any[] = [];
    if (joinedIds.length > 0) {
      const { data: jData, error: errJGoals } = await supabase
        .from("goals")
        .select("*")
        .in("id", joinedIds);
      if (errJGoals) throw formatSupabaseError(errJGoals);
      joinedGoals = jData ?? [];
    }

    const rawGoals = [...(owned ?? []), ...joinedGoals];
    if (rawGoals.length === 0) return [];

    const allGoalIds = rawGoals.map((g: any) => g.id);

    const [{ data: allDeps, error: errDeps }, { data: allMems, error: errMems }] = await Promise.all([
      supabase
        .from("deposits")
        .select("*")
        .in("goal_id", allGoalIds)
        .order("created_at", { ascending: true }),
      supabase
        .from("goal_members")
        .select("*")
        .in("goal_id", allGoalIds)
        .order("created_at", { ascending: true }),
    ]);

    if (errDeps) throw formatSupabaseError(errDeps);
    if (errMems) throw formatSupabaseError(errMems);

    const userIds = new Set<string>();
    rawGoals.forEach((g: any) => g.user_id && userIds.add(g.user_id));
    (allMems ?? []).forEach((m: any) => m.user_id && userIds.add(m.user_id));
    (allDeps ?? []).forEach((d: any) => {
      if (d.contributor_id) userIds.add(d.contributor_id);
      if (d.recorded_by) userIds.add(d.recorded_by);
    });

    const profileMap = new Map<string, UserProfile>();
    if (userIds.size > 0) {
      const { data: profs } = await supabase
        .from("profiles")
        .select("id, email, full_name, username")
        .in("id", Array.from(userIds));
      (profs ?? []).forEach((p: any) => profileMap.set(p.id, p));
    }

    return rawGoals.map((row: any) => {
      let meta: any = {};
      try {
        if (row.note_meta) meta = JSON.parse(row.note_meta);
      } catch {}

      const ownerProf = profileMap.get(row.user_id);

      const deposits: Deposit[] = (allDeps ?? [])
        .filter((d: any) => d.goal_id === row.id)
        .map((d: any) => {
          const contrib = d.contributor_id ? profileMap.get(d.contributor_id) : undefined;
          const rec = d.recorded_by ? profileMap.get(d.recorded_by) : undefined;
          return {
            id: d.id,
            amount: Number(d.amount),
            date: d.note || d.created_at?.slice(0, 10),
            contributorId: d.contributor_id,
            contributorName: contrib?.username || contrib?.full_name || "Anggota",
            recordedByName: rec?.username || rec?.full_name,
          };
        });

      const members: GoalMember[] = (allMems ?? [])
        .filter((m: any) => m.goal_id === row.id)
        .map((m: any) => ({
          ...m,
          profile: profileMap.get(m.user_id),
        }));

      return {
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
        type: "group" as const,
        ownerId: row.user_id,
        ownerName: ownerProf?.username || ownerProf?.full_name || "Pembuat Grup",
        members,
      };
    });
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
    const { data: rows, error } = await supabase
      .from("goal_members")
      .select("*")
      .eq("user_id", userId)
      .eq("status", "pending")
      .order("created_at", { ascending: false });

    if (error) throw formatSupabaseError(error);
    if (!rows || rows.length === 0) return [];

    const goalIds = Array.from(new Set(rows.map((r: any) => r.goal_id).filter(Boolean)));
    const inviterIds = Array.from(new Set(rows.map((r: any) => r.invited_by).filter(Boolean)));

    const [{ data: goalsData }, { data: invitersData }] = await Promise.all([
      goalIds.length > 0
        ? supabase.from("goals").select("id, title").in("id", goalIds)
        : Promise.resolve({ data: [] }),
      inviterIds.length > 0
        ? supabase.from("profiles").select("id, email, full_name, username").in("id", inviterIds)
        : Promise.resolve({ data: [] }),
    ]);

    const goalMap = new Map<string, any>();
    (goalsData ?? []).forEach((g: any) => goalMap.set(g.id, g));

    const inviterMap = new Map<string, UserProfile>();
    (invitersData ?? []).forEach((p: any) => inviterMap.set(p.id, p));

    return rows.map((r: any) => ({
      ...r,
      goal: goalMap.get(r.goal_id),
      inviter: r.invited_by ? inviterMap.get(r.invited_by) : undefined,
    }));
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
