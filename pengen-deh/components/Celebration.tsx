"use client";
import { useEffect, useRef, useState } from "react";
import type { Goal } from "@/types";
import { diffDays, todayISO, totalTarget } from "@/lib/calculator";
import { Modal } from "./ui";
import { Rp } from "./Privacy";

const COLORS = ["#FFB627", "#FF5C8A", "#27C3A0", "#6C63FF"];

// Ganti dua file ini dengan gif dan lagu kamu (taruh di folder public/celebration/).
const CAT_GIF = "/celebration/cat.gif";
const SONG = "/celebration/song.mp3";

export default function Celebration({ goal, onPurchase, onClose }: { goal: Goal; onPurchase: () => void; onClose: () => void }) {
  const days = Math.max(0, diffDays(goal.startDate, todayISO()));
  const audioRef = useRef<HTMLAudioElement>(null);
  const [needsTap, setNeedsTap] = useState(false); // browser memblokir autoplay
  const [gifFailed, setGifFailed] = useState(false);

  // Lagu diputar berulang selama kartu terbuka, dan berhenti saat kartu ditutup (unmount).
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.loop = true;
    audio.currentTime = 0;
    audio.play().catch(() => setNeedsTap(true));
    return () => { audio.pause(); audio.currentTime = 0; };
  }, []);

  function startAudio() {
    audioRef.current?.play().then(() => setNeedsTap(false)).catch(() => {});
  }

  return (
    <Modal title="Akhirnya, kebeli deh!" onClose={onClose}>
      <div className="relative overflow-hidden py-2 text-center">
        <div className="pointer-events-none absolute inset-0" aria-hidden>
          {Array.from({ length: 28 }, (_, i) => (
            <span key={i} className="confetti" style={{ left: `${(i * 37) % 100}%`, background: COLORS[i % 4], animationDelay: `${(i % 7) * 0.15}s`, animationDuration: `${2.2 + (i % 5) * 0.4}s` }} />
          ))}
        </div>

        <audio ref={audioRef} src={SONG} loop preload="auto" />

        {gifFailed ? (
          <div className="text-6xl" aria-hidden>🎉</div>
        ) : (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={CAT_GIF} alt="Kucing merayakan" onError={() => setGifFailed(true)}
            className="mx-auto h-28 w-auto max-w-full rounded-xl object-contain sm:h-36" />
        )}

        <h3 className="mt-2 font-display text-3xl font-extrabold">Selamat! {goal.title} tercapai.</h3>
        <p className="mx-auto mt-2 max-w-sm text-muted">
          Kamu berhasil mengumpulkan <b className="text-ink"><Rp value={totalTarget(goal)} /></b> dalam {days} hari. Konsistensimu terbayar.
        </p>
        {needsTap && (
          <button type="button" className="btn mt-3 !py-1 text-sm" onClick={startAudio}>🔊 Putar lagu</button>
        )}
        <div className="mt-5 flex flex-col justify-center gap-2 sm:flex-row">
          <button className="btn btn-primary" onClick={onPurchase}>✅ Tandai sudah dibeli</button>
          <button className="btn" onClick={onClose}>Nanti dulu</button>
        </div>
      </div>
    </Modal>
  );
}
