"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AppData, Category, Deposit, Goal, GoalType, UserProfile } from "@/types";
import { ScheduleItem, isDone, remaining, savedAmount, streakInfo, todayISO, totalTarget, uid } from "@/lib/calculator";
import { CATEGORIES } from "@/lib/categories";
import { makeSampleGoals } from "@/lib/sample";
import { parseBackup, prefs, serialize } from "@/lib/storage";
import { repository } from "@/lib/repository";
import { groupRepository } from "@/lib/groupRepository";
import { supabase } from "@/lib/supabase";
import { PrivacyContext, Rp } from "./Privacy";
import GoalForm from "./GoalForm";
import GoalCard from "./GoalCard";
import DepositModal from "./DepositModal";
import ScheduleView from "./ScheduleView";
import Charts from "./Charts";
import SettingsView from "./SettingsView";
import CapacityPanel from "./CapacityPanel";
import Celebration from "./Celebration";
import HistoryView from "./HistoryView";
import NotificationBell from "./NotificationBell";
import InviteMemberModal from "./InviteMemberModal";

type Tab = "impian" | "kalender" | "statistik" | "riwayat" | "pengaturan";
const TABS: { id: Tab; label: string; short: string; emoji: string }[] = [
  { id: "impian", label: "Semua Impian", short: "Impian", emoji: "🌟" },
  { id: "kalender", label: "Kalender Nabung", short: "Kalender", emoji: "🗓" },
  { id: "statistik", label: "Statistik", short: "Statistik", emoji: "📊" },
  { id: "riwayat", label: "Riwayat", short: "Riwayat", emoji: "🛍️" },
  { id: "pengaturan", label: "Pengaturan", short: "Atur", emoji: "⚙️" },
];

export default function AppShell({ username, onLogout }: { username?: string; onLogout?: () => void }) {
  const name = username ? username.charAt(0).toUpperCase() + username.slice(1) : "";
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(null);
  const [personalGoals, setPersonalGoals] = useState<Goal[]>([]);
  const [groupGoals, setGroupGoals] = useState<Goal[]>([]);
  const [wishScope, setWishScope] = useState<GoalType>("personal");

  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [tab, setTab] = useState<Tab>("impian");
  const [hidden, setHidden] = useState(false);
  const [dark, setDark] = useState(false);
  const [form, setForm] = useState<{ goal?: Goal; preset?: { category: Category; title: string; type?: GoalType } } | null>(null);
  const [depositFor, setDepositFor] = useState<Goal | null>(null);
  const [inviteFor, setInviteFor] = useState<Goal | null>(null);
  const [cat, setCat] = useState<Category | null>(null);
  const [wish, setWish] = useState("");
  const [toast, setToast] = useState("");
  const [capacity, setCapacity] = useState(0);
  const capRef = useRef(0);
  const [celebrate, setCelebrate] = useState<Goal | null>(null);

  const [syncError, setSyncError] = useState("");
  const [loadFailed, setLoadFailed] = useState(false);

  const pullStartY = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);

  const errText = (e: unknown) => {
    if (e instanceof Error) return e.message;
    if (e && typeof e === "object" && "message" in e) {
      return String((e as { message: unknown }).message);
    }
    try {
      return JSON.stringify(e);
    } catch {
      return "penyebab tidak diketahui";
    }
  };

  const flash = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => setToast(""), 3000);
  }, []);

  useEffect(() => {
    if (typeof window !== "undefined" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
  }, []);

  const refreshGroupGoals = useCallback(async (userId: string) => {
    try {
      const grp = await groupRepository.loadGroupGoals(userId);
      setGroupGoals(grp);
    } catch (e) {
      setSyncError(`Gagal memuat wishlist grup: ${errText(e)}`);
    }
  }, []);

  // Sinkronisasi diam-diam tanpa mengubah layar menjadi loading penuh
  const silentSyncAll = useCallback(async (userId?: string) => {
    try {
      const data = await repository.load();
      if (data) {
        setPersonalGoals(data.goals.filter((g) => (g.type ?? "personal") === "personal"));
        setCapacity(data.monthlyCapacity ?? 0);
        capRef.current = data.monthlyCapacity ?? 0;
      }
      if (userId) {
        await refreshGroupGoals(userId);
      }
    } catch {}
  }, [refreshGroupGoals]);

  const loadAll = useCallback(async (isManualRefresh = false) => {
    if (isManualRefresh) {
      setRefreshing(true);
    } else {
      setLoaded(false);
    }
    setLoadFailed(false);
    try {
      let data = await repository.load();
      if (!data) {
        data = { version: 1, goals: makeSampleGoals() };
        await repository.save(data);
      }
      setPersonalGoals(data.goals.filter((g) => (g.type ?? "personal") === "personal"));
      setCapacity(data.monthlyCapacity ?? 0);
      capRef.current = data.monthlyCapacity ?? 0;
      setHidden(prefs.getHidden());
      setDark(document.documentElement.classList.contains("dark"));
      setSyncError("");

      const u = await groupRepository.getCurrentUser();
      setCurrentUser(u);
      if (u) {
        await refreshGroupGoals(u.id);
      }
      if (isManualRefresh) {
        flash("Data berhasil diperbarui 🔄");
      }
    } catch (e) {
      setSyncError(errText(e));
      if (!isManualRefresh) setLoadFailed(true);
    } finally {
      setLoaded(true);
      setRefreshing(false);
    }
  }, [refreshGroupGoals, flash]);

  useEffect(() => {
    void loadAll(false);
  }, [loadAll]);

  // Realtime WebSocket untuk semua perubahan grup + auto-sync saat aplikasi homescreen dibuka kembali
  useEffect(() => {
    if (!currentUser) return;

    const ch = supabase
      .channel(`realtime-sync-${currentUser.id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "deposits" }, () => {
        void refreshGroupGoals(currentUser.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "goal_members" }, () => {
        void refreshGroupGoals(currentUser.id);
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "goals" }, () => {
        void silentSyncAll(currentUser.id);
      })
      .subscribe();

    const handleResume = () => {
      if (document.visibilityState === "visible") {
        void silentSyncAll(currentUser.id);
      }
    };
    window.addEventListener("focus", handleResume);
    document.addEventListener("visibilitychange", handleResume);

    const interval = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshGroupGoals(currentUser.id);
      }
    }, 12000);

    return () => {
      void supabase.removeChannel(ch);
      window.removeEventListener("focus", handleResume);
      document.removeEventListener("visibilitychange", handleResume);
      window.clearInterval(interval);
    };
  }, [currentUser, refreshGroupGoals, silentSyncAll]);

  const persistPersonal = useCallback((next: Goal[], cap: number) => {
    const d: AppData = { version: 1, goals: next, monthlyCapacity: cap || undefined };
    repository.save(d).then(() => setSyncError(""), (e) => setSyncError(errText(e)));
  }, []);

  const commitPersonal = useCallback((next: Goal[]) => {
    setPersonalGoals(next);
    persistPersonal(next, capRef.current);
  }, [persistPersonal]);

  const patchPersonal = (id: string, fn: (g: Goal) => Goal) => {
    const old = personalGoals.find((g) => g.id === id);
    if (!old) return;
    const nu = fn(old);
    commitPersonal(personalGoals.map((g) => (g.id === id ? nu : g)));
    if (!isDone(old) && isDone(nu)) setCelebrate(nu);
  };

  async function saveGoal(g: Goal) {
    if (g.type === "group") {
      if (!currentUser) {
        alert("Kamu harus login terlebih dahulu untuk membuat Wishlist Grup.");
        return;
      }
      try {
        await groupRepository.saveGroupGoal(g, currentUser.id);
        const optimistic: Goal = {
          ...g,
          ownerId: g.ownerId ?? currentUser.id,
          ownerName: g.ownerName ?? (currentUser.username || currentUser.full_name),
          members: g.members ?? [],
        };
        setGroupGoals((prev) =>
          prev.some((x) => x.id === optimistic.id)
            ? prev.map((x) => (x.id === optimistic.id ? optimistic : x))
            : [optimistic, ...prev]
        );
        setWishScope("group");
        setForm(null);
        flash("Wishlist Grup tersimpan 🎉");
        await refreshGroupGoals(currentUser.id);
      } catch (e) {
        alert(`Gagal menyimpan wishlist grup: ${errText(e)}`);
      }
      return;
    }

    commitPersonal(
      personalGoals.some((x) => x.id === g.id)
        ? personalGoals.map((x) => (x.id === g.id ? g : x))
        : [g, ...personalGoals]
    );
    setWishScope("personal");
    setForm(null);
    flash("Impian tersimpan 🎉");
  }

  async function addDeposit(goal: Goal, d: Deposit) {
    if (goal.type === "group") {
      if (!currentUser) return;
      try {
        await groupRepository.addGroupDeposit({
          goalId: goal.id,
          amount: d.amount,
          date: d.date,
          contributorId: d.contributorId || currentUser.id,
          recordedBy: currentUser.id,
          scheduleDate: d.scheduleDate,
          method: d.method,
          verified: d.verified,
        });
        await refreshGroupGoals(currentUser.id);
        setDepositFor(null);
        flash("Tabungan grup tercatat. Mantap! 👥");
      } catch (e) {
        alert(`Gagal mencatat tabungan grup: ${errText(e)}`);
      }
      return;
    }

    patchPersonal(goal.id, (g) => ({ ...g, deposits: [...g.deposits, d] }));
    setDepositFor(null);
    flash("Tabungan tercatat. Mantap!");
  }

  async function removeDeposit(goal: Goal, depositId: string) {
    if (goal.type === "group") {
      if (!currentUser) return;
      try {
        await groupRepository.removeGroupDeposit(depositId);
        await refreshGroupGoals(currentUser.id);
      } catch (e) {
        alert(`Gagal menghapus setoran: ${errText(e)}`);
      }
      return;
    }
    patchPersonal(goal.id, (x) => ({ ...x, deposits: x.deposits.filter((d) => d.id !== depositId) }));
  }

  async function verifyGroupDeposit(deposit: Deposit) {
    if (!currentUser) return;
    try {
      await groupRepository.toggleVerifyDeposit(deposit);
      await refreshGroupGoals(currentUser.id);
      flash(deposit.verified ? "Verifikasi dibatalkan." : "Setoran diverifikasi sah! ✅");
    } catch (e) {
      alert(`Gagal memperbarui verifikasi: ${errText(e)}`);
    }
  }

  async function nudgeGroupMember(goal: Goal, memberUserId: string, memberUsername: string, suggestedAmount: number) {
    if (!currentUser) return;
    const rp = new Intl.NumberFormat("id-ID", {
      style: "currency",
      currency: "IDR",
      maximumFractionDigits: 0,
    }).format(suggestedAmount);

    try {
      await groupRepository.sendNudge({
        goalId: goal.id,
        fromUserId: currentUser.id,
        toUserId: memberUserId,
        message: `Yuk setor bagianmu (${rp}/${goal.frequency}) untuk wishlist grup "${goal.title}"!`,
      });
      flash(`Colekan terkirim ke @${memberUsername}! 👋`);
    } catch (e) {
      alert(`Gagal mengirim colek: ${errText(e)}`);
    }
  }

  async function toggleSchedule(goal: Goal, item: ScheduleItem) {
    if (goal.type === "group") {
      if (!currentUser) return;
      try {
        if (item.done) {
          const existing = goal.deposits.find(
            (d) =>
              (d.scheduleDate === item.date || d.date === item.date) &&
              (d.contributorId === currentUser.id || (!d.contributorId && goal.ownerId === currentUser.id))
          );
          if (existing) {
            await groupRepository.removeGroupDeposit(existing.id);
            flash("Setoran kalender grup dibatalkan.");
          }
        } else {
          await groupRepository.addGroupDeposit({
            goalId: goal.id,
            amount: item.amount,
            date: todayISO(),
            scheduleDate: item.date,
            contributorId: currentUser.id,
            recordedBy: currentUser.id,
            method: "Via Kalender",
            verified: goal.ownerId === currentUser.id,
          });
          flash("Setoran kalender grup tercatat! 👥");
        }
        await refreshGroupGoals(currentUser.id);
      } catch (e) {
        alert(`Gagal memperbarui jadwal grup: ${errText(e)}`);
      }
      return;
    }

    patchPersonal(goal.id, (g) => ({
      ...g,
      deposits: item.done
        ? g.deposits.filter((d) => d.scheduleDate !== item.date && d.date !== item.date)
        : [
            ...g.deposits,
            { id: uid(), date: todayISO(), amount: item.amount, scheduleDate: item.date, method: "Via Kalender" },
          ],
    }));
    flash(item.done ? "Setoran kalender dibatalkan." : "Setoran kalender tercatat! ✅");
  }

  async function del(g: Goal) {
    if (!confirm(`Hapus impian "${g.title}"? Riwayat setorannya ikut terhapus.`)) return;
    if (g.type === "group") {
      if (!currentUser) return;
      try {
        await groupRepository.deleteGroupGoal(g.id);
        await refreshGroupGoals(currentUser.id);
        flash("Wishlist grup dihapus.");
      } catch (e) {
        alert(`Gagal menghapus: ${errText(e)}`);
      }
      return;
    }
    commitPersonal(personalGoals.filter((x) => x.id !== g.id));
  }

  async function leaveGroup(g: Goal) {
    if (!currentUser) return;
    if (!confirm(`Keluar dari wishlist grup "${g.title}"?`)) return;
    try {
      await groupRepository.leaveGroupGoal(g.id, currentUser.id);
      setGroupGoals((prev) => prev.filter((x) => x.id !== g.id));
      flash(`Kamu keluar dari "${g.title}".`);
    } catch (e) {
      alert(`Gagal keluar dari grup: ${errText(e)}`);
    }
  }

  async function purchase(g: Goal) {
    if (g.type === "group") {
      if (!currentUser) return;
      try {
        await groupRepository.saveGroupGoal({ ...g, purchasedAt: todayISO() }, currentUser.id);
        await refreshGroupGoals(currentUser.id);
        flash("Wishlist grup dicatat sudah dibeli! 🛍️");
      } catch (e) {
        alert(`Gagal memperbarui status: ${errText(e)}`);
      }
      return;
    }
    patchPersonal(g.id, (x) => ({ ...x, purchasedAt: todayISO() }));
    flash("Dicatat sebagai sudah dibeli. Nikmati! 🛍️");
  }

  async function undoPurchase(id: string) {
    const grp = groupGoals.find((g) => g.id === id);
    if (grp && currentUser) {
      try {
        await groupRepository.saveGroupGoal({ ...grp, purchasedAt: undefined }, currentUser.id);
        await refreshGroupGoals(currentUser.id);
      } catch (e) {
        alert(`Gagal membatalkan status: ${errText(e)}`);
      }
      return;
    }
    patchPersonal(id, (g) => ({ ...g, purchasedAt: undefined }));
  }

  const saveCapacity = (n: number) => {
    setCapacity(n);
    capRef.current = n;
    persistPersonal(personalGoals, n);
  };

  const moveGoal = (id: string, dir: -1 | 1) => {
    const ids = active.map((g) => g.id);
    const i = ids.indexOf(id);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= ids.length) return;
    const a = personalGoals.findIndex((g) => g.id === ids[i]);
    const b = personalGoals.findIndex((g) => g.id === ids[j]);
    const next = [...personalGoals];
    [next[a], next[b]] = [next[b], next[a]];
    commitPersonal(next);
  };

  const toggleDark = () => {
    const v = !dark;
    document.documentElement.classList.toggle("dark", v);
    prefs.setTheme(v);
    setDark(v);
  };
  const toggleHidden = () => {
    prefs.setHidden(!hidden);
    setHidden(!hidden);
  };

  function exportJSON() {
    const url = URL.createObjectURL(new Blob([serialize({ version: 1, goals: personalGoals })], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `pengen-deh-backup-${todayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
  async function importJSON(file: File) {
    try {
      const data = parseBackup(await file.text());
      if (!confirm(`Impor ${data.goals.length} impian pribadi? Data pribadi di perangkat ini akan diganti.`)) return;
      commitPersonal(data.goals);
      flash("Backup berhasil diimpor.");
    } catch (e) {
      alert(e instanceof Error ? e.message : "Gagal membaca file backup.");
    }
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (window.scrollY === 0 && !refreshing) {
      pullStartY.current = e.touches[0].clientY;
    } else {
      pullStartY.current = null;
    }
  }

  function handleTouchMove(e: React.TouchEvent) {
    if (pullStartY.current === null) return;
    const delta = e.touches[0].clientY - pullStartY.current;
    if (delta > 0 && window.scrollY === 0) {
      setPullDistance(Math.min(delta, 90));
    } else {
      setPullDistance(0);
    }
  }

  function handleTouchEnd() {
    if (pullDistance >= 65 && !refreshing) {
      void loadAll(true);
    }
    pullStartY.current = null;
    setPullDistance(0);
  }

  const scopedGoals = wishScope === "personal" ? personalGoals : groupGoals;
  const allCombinedGoals = useMemo(() => [...personalGoals, ...groupGoals], [personalGoals, groupGoals]);

  const live = useMemo(() => scopedGoals.filter((g) => !g.purchasedAt), [scopedGoals]);
  const allActiveCombined = useMemo(
    () => allCombinedGoals.filter((g) => !g.purchasedAt && !isDone(g)),
    [allCombinedGoals]
  );
  const bought = useMemo(() => allCombinedGoals.filter((g) => g.purchasedAt), [allCombinedGoals]);
  const active = useMemo(() => live.filter((g) => !isDone(g)), [live]);
  const finished = useMemo(() => live.filter(isDone), [live]);
  const streak = useMemo(() => streakInfo(allCombinedGoals), [allCombinedGoals]);
  const sum = useMemo(
    () => ({
      target: live.reduce((s, g) => s + totalTarget(g), 0),
      saved: live.reduce((s, g) => s + savedAmount(g), 0),
      left: live.reduce((s, g) => s + remaining(g), 0),
    }),
    [live]
  );

  if (!loaded) return <div className="grid min-h-dvh place-items-center font-display text-xl font-bold">Sebentar ya…</div>;
  if (loadFailed)
    return (
      <div className="grid min-h-dvh place-items-center px-4">
        <div className="card max-w-md space-y-3 p-6">
          <h1 className="font-display text-2xl font-extrabold">Data belum bisa dimuat</h1>
          <p className="text-sm text-muted">
            Penyebab dari server: <b className="text-ink">{syncError}</b>
          </p>
          <button className="btn btn-primary" onClick={() => void loadAll(false)}>
            Coba lagi
          </button>
        </div>
      </div>
    );

  const nav = (cls: string) => (
    <nav aria-label="Navigasi utama" className={cls}>
      {TABS.map((t) => (
        <button
          key={t.id}
          onClick={() => setTab(t.id)}
          aria-current={tab === t.id ? "page" : undefined}
          className={`flex flex-1 flex-col items-center gap-0.5 rounded-xl px-2 py-1.5 text-xs font-bold md:flex-none md:flex-row md:gap-2 md:px-4 md:text-sm ${
            tab === t.id ? "bg-ink text-bg" : "hover:bg-mango/30"
          }`}
        >
          <span aria-hidden>{t.emoji}</span>
          <span className="md:hidden">{t.short}</span>
          <span className="hidden md:inline">{t.label}</span>
        </button>
      ))}
    </nav>
  );

  return (
    <PrivacyContext.Provider value={hidden}>
      <div
        className="mx-auto max-w-6xl px-4 pb-28 pt-4 md:pb-10"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {(pullDistance > 15 || refreshing) && (
          <div className="mb-3 flex items-center justify-center">
            <span className="rounded-full border-2 border-line bg-mango px-3 py-1 text-xs font-extrabold text-[#16132e]">
              {refreshing ? "🔄 Memperbarui data..." : pullDistance >= 65 ? "⬆️ Lepas untuk refresh" : "⬇️ Tarik ke bawah untuk refresh"}
            </span>
          </div>
        )}

        <header className="mb-5 flex flex-wrap items-center justify-between gap-2">
          <div className="font-display text-2xl font-extrabold">
            Pengen Deh<span className="text-pink">.</span>
          </div>
          {nav("hidden gap-1 md:flex")}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              className="btn"
              disabled={refreshing}
              onClick={() => void loadAll(true)}
              aria-label="Refresh data"
              title="Refresh data"
            >
              <span className={refreshing ? "inline-block animate-spin" : ""}>🔄</span>
              <span className="hidden sm:inline">{refreshing ? "Memuat..." : "Refresh"}</span>
            </button>
            {currentUser && (
              <NotificationBell
                currentUserId={currentUser.id}
                goals={allCombinedGoals}
                onAccepted={() => {
                  void refreshGroupGoals(currentUser.id);
                  setWishScope("group");
                  flash("Berhasil bergabung ke Wishlist Grup! 🎉");
                }}
                onQuickDeposit={(goal) => setDepositFor(goal)}
              />
            )}
            <button className="btn" onClick={toggleHidden} aria-pressed={hidden} title="Sembunyikan/tampilkan nominal">
              {hidden ? "🙈" : "👁️"}
              <span className="hidden sm:inline">{hidden ? "Tampilkan nominal" : "Sembunyikan nominal"}</span>
            </button>
            <button className="btn" onClick={toggleDark} aria-label="Ganti mode terang/gelap">
              {dark ? "☀️" : "🌙"}
            </button>
            {onLogout && (
              <button className="btn" onClick={onLogout}>
                Keluar
              </button>
            )}
          </div>
        </header>

        {syncError && (
          <div role="alert" className="card mb-4 bg-pink p-3 text-sm font-bold text-white">
            {syncError}
          </div>
        )}

        {tab === "impian" && (
          <div className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              {name ? <h2 className="font-display text-2xl font-extrabold sm:text-3xl">Halo, {name}! 👋</h2> : <span />}
              {streak.streak > 0 && (
                <span className="rounded-full border-2 border-line bg-mango px-3 py-1 text-sm font-bold text-[#16132e]">
                  🔥 {streak.streak} hari berturut-turut
                </span>
              )}
            </div>

            {!streak.doneToday && active.length > 0 && (
              <div className="card flex flex-wrap items-center justify-between gap-2 bg-pink/20 p-3 text-sm font-semibold">
                {streak.streak > 0
                  ? `Streak ${streak.streak} hari menunggu. Setor hari ini biar tidak putus.`
                  : "Belum ada setoran hari ini. Sedikit pun berarti!"}
                <button className="btn btn-primary" onClick={() => setDepositFor(active[0])}>
                  + Catat sekarang
                </button>
              </div>
            )}

            <section className="card bg-mango p-5 text-[#16132e] sm:p-8">
              <h1 className="font-display text-4xl font-extrabold sm:text-6xl">Mau Apa ya?</h1>
              <p className="mt-1 max-w-xl font-medium">Pilih jenisnya, ketik yang spesifik, lalu kita hitung nabungnya bareng.</p>
              <div className="mt-4 flex flex-wrap gap-2">
                {CATEGORIES.map((c) => (
                  <button key={c.id} className="pill" aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)}>
                    <span aria-hidden>{c.emoji}</span>
                    {c.label}
                  </button>
                ))}
              </div>
              <form
                className="mt-4 flex flex-col gap-2 sm:flex-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  setForm({ preset: { category: cat ?? "lainnya", title: wish.trim(), type: wishScope } });
                  setWish("");
                }}
              >
                <input
                  className="input !bg-white !text-[#16132e]"
                  value={wish}
                  onChange={(e) => setWish(e.target.value)}
                  aria-label="Keinginanmu"
                  placeholder={wishScope === "group" ? "Mis. Villa Bali Bareng, Kado Teman…" : "Mis. Liburan ke Jepang, Rakit PC RTX…"}
                />
                <button className="btn bg-ink !text-bg sm:shrink-0">Rencanakan!</button>
              </form>
            </section>

            {/* Switcher Wishlist Pribadi vs Wishlist Grup */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex gap-2 rounded-2xl border-2 border-line bg-surface p-1.5">
                <button
                  type="button"
                  onClick={() => setWishScope("personal")}
                  className={`rounded-xl px-4 py-2 text-sm font-extrabold transition ${
                    wishScope === "personal" ? "bg-ink text-bg" : "hover:bg-mango/30"
                  }`}
                >
                  👤 Wishlist Pribadi ({personalGoals.filter((g) => !g.purchasedAt).length})
                </button>
                <button
                  type="button"
                  onClick={() => setWishScope("group")}
                  className={`rounded-xl px-4 py-2 text-sm font-extrabold transition ${
                    wishScope === "group" ? "bg-mint text-[#16132e]" : "hover:bg-mango/30"
                  }`}
                >
                  👥 Wishlist Grup ({groupGoals.filter((g) => !g.purchasedAt).length})
                </button>
              </div>

              {wishScope === "group" && currentUser && (
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => setForm({ preset: { category: "lainnya", title: "", type: "group" } })}
                >
                  + Buat Wishlist Grup
                </button>
              )}
            </div>

            {wishScope === "personal" && personalGoals.some((g) => g.isSample) && (
              <div className="card flex flex-wrap items-center justify-between gap-2 bg-mint/20 p-3 text-sm font-medium">
                Ini data contoh biar kamu kebayang. Bebas diutak-atik.
                <button
                  className="btn"
                  onClick={() => {
                    commitPersonal(personalGoals.filter((g) => !g.isSample));
                    flash("Data contoh dihapus.");
                  }}
                >
                  Hapus Data Contoh
                </button>
              </div>
            )}

            <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label="Ringkasan">
              {[
                { l: wishScope === "group" ? "Total target grup" : "Total target pribadi", v: <Rp value={sum.target} /> },
                { l: "Uang terkumpul", v: <Rp value={sum.saved} /> },
                { l: "Sisa yang harus dikumpulkan", v: <Rp value={sum.left} /> },
                { l: "Target aktif / tercapai", v: `${active.length} / ${finished.length}` },
              ].map((c) => (
                <div key={c.l} className="card p-3 sm:p-4">
                  <div className="text-xs font-semibold text-muted sm:text-sm">{c.l}</div>
                  <div className="mt-1 break-words font-display text-lg font-extrabold sm:text-2xl">{c.v}</div>
                </div>
              ))}
            </section>

            {wishScope === "personal" && active.length > 0 && (
              <CapacityPanel goals={active} capacity={capacity} onSaveCapacity={saveCapacity} onMove={moveGoal} />
            )}

            <section>
              <h2 className="mb-3 font-display text-2xl font-extrabold">
                {wishScope === "group" ? "Wishlist Grup Aktif 👥" : "Wishlist Pribadi Aktif"}
              </h2>
              {active.length === 0 ? (
                <div className="card p-6 text-center">
                  {wishScope === "group"
                    ? currentUser
                      ? "Belum ada wishlist grup. Klik '+ Buat Wishlist Grup' atau cek ajakan teman di ikon lonceng 🔔."
                      : "Login dengan akunmu untuk membuat atau bergabung ke Wishlist Grup."
                    : "Belum ada impian aktif. Ketik keinginanmu di atas untuk mulai."}
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {active.map((g) => (
                    <GoalCard
                      key={g.id}
                      goal={g}
                      currentUserId={currentUser?.id}
                      onDeposit={() => setDepositFor(g)}
                      onEdit={() => setForm({ goal: g })}
                      onDelete={() => void del(g)}
                      onRemoveDeposit={(id) => void removeDeposit(g, id)}
                      onVerifyDeposit={(dep) => void verifyGroupDeposit(dep)}
                      onNudgeMember={(uidMember, uname, amt) => void nudgeGroupMember(g, uidMember, uname, amt)}
                      onInvite={() => setInviteFor(g)}
                      onLeaveGroup={() => void leaveGroup(g)}
                    />
                  ))}
                </div>
              )}
            </section>

            {finished.length > 0 && (
              <section>
                <h2 className="mb-3 font-display text-2xl font-extrabold">Siap Dibeli 🎉</h2>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {finished.map((g) => (
                    <GoalCard
                      key={g.id}
                      goal={g}
                      currentUserId={currentUser?.id}
                      onPurchase={() => void purchase(g)}
                      onDeposit={() => setDepositFor(g)}
                      onEdit={() => setForm({ goal: g })}
                      onDelete={() => void del(g)}
                      onRemoveDeposit={(id) => void removeDeposit(g, id)}
                      onVerifyDeposit={(dep) => void verifyGroupDeposit(dep)}
                      onNudgeMember={(uidMember, uname, amt) => void nudgeGroupMember(g, uidMember, uname, amt)}
                      onInvite={() => setInviteFor(g)}
                      onLeaveGroup={() => void leaveGroup(g)}
                    />
                  ))}
                </div>
              </section>
            )}
          </div>
        )}

        {tab === "kalender" && (
          <ScheduleView
            goals={allActiveCombined}
            currentUserId={currentUser?.id}
            onToggle={(goal, item) => void toggleSchedule(goal, item)}
          />
        )}
        {tab === "statistik" && <Charts goals={live} />}
        {tab === "riwayat" && (
          <HistoryView
            goals={bought}
            currentUserId={currentUser?.id}
            onUndo={(id) => void undoPurchase(id)}
            onDelete={(g) => void del(g)}
          />
        )}
        {tab === "pengaturan" && (
          <SettingsView
            dark={dark}
            hasSample={personalGoals.some((g) => g.isSample)}
            onToggleDark={toggleDark}
            onExport={exportJSON}
            onImport={importJSON}
            onClearSample={() => {
              commitPersonal(personalGoals.filter((g) => !g.isSample));
              flash("Data contoh dihapus.");
            }}
            onReset={() => {
              if (confirm("Hapus SEMUA data pribadi di perangkat ini? Ini tidak bisa dibatalkan.")) {
                commitPersonal([]);
                flash("Semua data dihapus.");
              }
            }}
          />
        )}

        <footer className="mt-10 space-y-1 text-center text-sm font-medium text-muted">
          <p>Sedikit demi sedikit, lama-lama jadi bukit. Satu setoran hari ini bikin impianmu makin dekat. 💛</p>
          <p className="font-bold text-ink">Created by Dani</p>
        </footer>
      </div>

      {nav("fixed inset-x-0 bottom-0 z-40 flex gap-1 border-t-2 border-line bg-surface p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:hidden")}

      {toast && (
        <div role="status" className="card fixed bottom-24 left-1/2 z-50 -translate-x-1/2 bg-mint px-4 py-2 text-sm font-bold text-[#16132e] md:bottom-6">
          {toast}
        </div>
      )}
      {form && (
        <GoalForm
          key={form.goal?.id ?? "baru"}
          goal={form.goal}
          preset={form.preset}
          canUseGroup={!!currentUser}
          onSave={(g) => void saveGoal(g)}
          onClose={() => setForm(null)}
        />
      )}
      {celebrate && (
        <Celebration
          goal={celebrate}
          onPurchase={() => {
            void purchase(celebrate);
            setCelebrate(null);
          }}
          onClose={() => setCelebrate(null)}
        />
      )}
      {depositFor && (
        <DepositModal
          goal={depositFor}
          currentUserId={currentUser?.id}
          currentUserName={currentUser?.username || currentUser?.full_name || name}
          onSave={(d) => void addDeposit(depositFor, d)}
          onClose={() => setDepositFor(null)}
        />
      )}
      {inviteFor && currentUser && (
        <InviteMemberModal
          goal={inviteFor}
          currentUserId={currentUser.id}
          onInvited={() => void refreshGroupGoals(currentUser.id)}
          onClose={() => setInviteFor(null)}
        />
      )}
    </PrivacyContext.Provider>
  );
}
