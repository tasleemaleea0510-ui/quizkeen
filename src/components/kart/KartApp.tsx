"use client";

import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ArrowLeft, ArrowRight, Flag, Gamepad2, Map as MapIcon, Users } from "lucide-react";
import { COLOR_PRESETS, KARTS, bestTimeFor, formatTime, game } from "./store";
import { MAPS, makeRoomCode, mapFromCode } from "./maps";

/**
 * Keen Kart's front door.
 *
 * The race engine was written as a standalone game with its own URL. Here the
 * lobby is the same three decisions — who you are, which kart, which track — but
 * it opens from QuizKeen and wears the app's clothes. A room lives in the query
 * string, so an invite link (`/kart?room=ABCD1`) drops a friend straight onto
 * the grid without a second route.
 *
 * The 3D canvas is client-only: three.js has no server render, and pulling it in
 * with `ssr: false` keeps the lobby's HTML fast and the engine out of the first
 * payload until someone actually picks a room.
 */
const Game = dynamic(() => import("./Game").then((m) => m.Game), {
  ssr: false,
  loading: () => (
    <div className="kart-root grid min-h-[100dvh] place-items-center bg-slate-950">
      <p className="font-display text-lg font-extrabold text-indigo-200">Warming up engines…</p>
    </div>
  ),
});

export default function KartApp() {
  const [room, setRoom] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [kart, setKart] = useState("oobi");
  const [color, setColor] = useState("#ff3b3b");
  const [mapIdx, setMapIdx] = useState(0);
  const [code, setCode] = useState("");
  // Read after mount: localStorage is not available while the page is rendered
  // on the server, and a stored time in the first client render would not match
  // the server's "inget än" (React hydration error #425).
  const [best, setBest] = useState(0);

  // Restore the racer's last look, and honour an invite link.
  useEffect(() => {
    // Storage can be blocked (sandboxed iframe, privacy mode) or hold a stale
    // kart id from an older build. Neither may stop the lobby or load a 404
    // model into the scene, so every value is read defensively.
    let nm = "";
    let k = "oobi";
    let c = "#ff3b3b";
    try {
      nm = localStorage.getItem("kart-name") ?? "";
      k = localStorage.getItem("kart-kart") ?? "oobi";
      c = localStorage.getItem("kart-color") ?? "#ff3b3b";
    } catch {
      /* a browser without storage still races */
    }
    if (!KARTS.some((x) => x.id === k)) k = "oobi";
    if (!/^#[0-9a-f]{6}$/i.test(c)) c = "#ff3b3b";
    setName(nm);
    setKart(k);
    setColor(c);

    const wanted = new URL(window.location.href).searchParams.get("room");
    if (wanted) {
      game.name = nm.trim().slice(0, 14) || "Racer";
      game.kart = k;
      game.color = c;
      game.training = false;
      // Entering a room is the join, not loading the lobby: the host is the
      // earliest *racer* in the room, so a pupil who idled on /kart before
      // typing a code must not outrank a host who has been waiting in it.
      game.joined = Date.now();
      game.hostCache = "";
      setRoom(wanted.toUpperCase());
      setCode(wanted.toUpperCase());
    }
  }, []);

  useEffect(() => {
    setBest(bestTimeFor(MAPS[mapIdx]!.id));
  }, [mapIdx]);

  const go = (roomCode: string, training = false) => {
    const nm = name.trim().slice(0, 14) || `Racer${Math.floor(Math.random() * 90 + 10)}`;
    try {
      localStorage.setItem("kart-name", nm);
      localStorage.setItem("kart-kart", kart);
      localStorage.setItem("kart-color", color);
    } catch {
      /* storage is a convenience here, not a requirement to race */
    }
    game.name = nm;
    game.color = color;
    game.kart = kart;
    game.phase = "grid";
    game.training = training;
    game.joined = Date.now();
    game.hostCache = "";
    const url = new URL(window.location.href);
    url.searchParams.set("room", roomCode);
    window.history.replaceState(null, "", url);
    setRoom(roomCode);
  };

  if (room) return <Game room={room} />;

  const track = MAPS[mapIdx]!;

  return (
    <div className="kart-root relative min-h-screen overflow-hidden bg-slate-950">
      <div aria-hidden className="pointer-events-none absolute inset-0">
        {/* eslint-disable-next-line @next/next/no-img-element -- local hero art, not an optimised photo */}
        <img src="/kart/hero.jpg" alt="" className="h-full w-full object-cover opacity-35" />
        <div className="absolute inset-0 bg-gradient-to-b from-slate-950/70 via-slate-950/85 to-slate-950" />
        <span className="absolute -left-32 top-10 h-96 w-96 rounded-full bg-indigo-600/30 blur-[110px]" />
        <span className="absolute -right-24 top-40 h-96 w-96 rounded-full bg-fuchsia-600/20 blur-[120px]" />
      </div>

      <div className="relative mx-auto w-full max-w-6xl px-4 py-10 sm:px-6 lg:py-14">
        <div className="flex items-center justify-between gap-4">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-bold text-slate-300 transition hover:border-white/25 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> QuizKeen
          </Link>
          <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-3 py-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-300">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            Live · flera spelare
          </span>
        </div>

        <header className="mt-8 max-w-2xl">
          <p className="font-display text-xs font-black uppercase tracking-[0.32em] text-indigo-300">Gamemode</p>
          <h1 className="mt-3 font-display text-5xl font-extrabold leading-[0.95] tracking-tight text-white sm:text-7xl">
            Keen{" "}
            <span className="bg-gradient-to-r from-sky-300 via-indigo-300 to-fuchsia-300 bg-clip-text text-transparent">
              Kart
            </span>
          </h1>
          <p className="mt-4 text-base leading-relaxed text-slate-300">
            Elva banor, fem karts, driftrök och items värda att sno. Välj bana, tryck gas och kör ifrån klassen —
            eller träna mot botar innan du bjuder in någon.
          </p>
          <div className="mt-5 flex flex-wrap gap-2 text-xs font-bold text-slate-300">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
              <MapIcon className="h-3.5 w-3.5 text-sky-300" /> {MAPS.length} banor
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
              <Users className="h-3.5 w-3.5 text-violet-300" /> Live · flera spelare
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1.5">
              <Gamepad2 className="h-3.5 w-3.5 text-amber-300" /> Tangentbord & touch
            </span>
          </div>
        </header>

        <div className="mt-9 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
          {/* ── Your kart ─────────────────────────────────────────────── */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.045] p-5 backdrop-blur-xl sm:p-6">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-indigo-500/20 text-indigo-200">
                <Flag className="h-4 w-4" />
              </span>
              <h2 className="font-display text-lg font-extrabold text-white">Din kart</h2>
            </div>

            <label htmlFor="kart-name" className="mt-5 block text-xs font-bold uppercase tracking-wider text-slate-400">
              Namn
            </label>
            <input
              id="kart-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={14}
              placeholder="Speedy"
              className="mt-1.5 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5 text-sm font-bold text-white placeholder:text-slate-600 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/25"
            />

            <p className="mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Välj kart</p>
            <div className="mt-2 grid grid-cols-5 gap-2">
              {KARTS.map((k, i) => (
                <button
                  key={k.id}
                  type="button"
                  onClick={() => setKart(k.id)}
                  aria-pressed={kart === k.id}
                  className={`kart-pick ${kart === k.id ? "kart-pick-on" : ""}`}
                >
                  {/* The swatches are the same five colours kart.css paints the models with. */}
                  <span className={`kart-swatch kart-swatch-${i + 1}`} />
                  <span className="text-[11px] font-bold text-white">{k.label}</span>
                </button>
              ))}
            </div>

            <p className="mt-5 text-xs font-bold uppercase tracking-wider text-slate-400">Färg</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`Färg ${c}`}
                  onClick={() => setColor(c)}
                  className={`color-dot ${color === c ? "color-dot-on" : ""}`}
                  style={{ background: c }}
                />
              ))}
              <label className="ml-1 flex cursor-pointer items-center gap-1.5 text-[11px] font-bold text-slate-400">
                <input
                  type="color"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                  className="h-8 w-10 cursor-pointer rounded border border-white/20 bg-transparent"
                />
                Egen färg
              </label>
            </div>
          </section>

          {/* ── The track ─────────────────────────────────────────────── */}
          <section className="rounded-3xl border border-white/10 bg-white/[0.045] p-5 backdrop-blur-xl sm:p-6">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-xl bg-sky-500/20 text-sky-200">
                <MapIcon className="h-4 w-4" />
              </span>
              <h2 className="font-display text-lg font-extrabold text-white">Bana</h2>
            </div>

            <div className="mt-4 grid grid-cols-3 gap-2 sm:grid-cols-4">
              {MAPS.map((m, i) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMapIdx(i)}
                  title={m.blurb}
                  aria-pressed={mapIdx === i}
                  className={`map-pick ${mapIdx === i ? "map-pick-on" : ""}`}
                >
                  <span className="text-xl">{m.emoji}</span>
                  <span>{m.name}</span>
                </button>
              ))}
            </div>

            <p className="mt-3 rounded-xl border border-white/10 bg-slate-950/40 px-3 py-2 text-xs leading-relaxed text-slate-300">
              <span className="font-extrabold text-white">
                {track.emoji} {track.name}
              </span>{" "}
              — {track.blurb}
              <span className="mt-1 block text-[11px] font-bold text-indigo-300">
                🏁 Personbästa: {best ? formatTime(best) : "inget än — kör först!"}
              </span>
            </p>

            <button
              type="button"
              onClick={() => go(makeRoomCode(mapIdx))}
              className="btn-race mt-4 flex h-12 w-full items-center justify-center gap-2 text-base"
            >
              Skapa race <ArrowRight className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => go(`T${makeRoomCode(mapIdx).slice(1)}`, true)}
              className="mt-2 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.04] text-sm font-extrabold text-slate-200 transition hover:border-white/30 hover:bg-white/[0.08]"
            >
              Träna mot botar
            </button>
          </section>
        </div>

        {/* ── Join + controls ─────────────────────────────────────────── */}
        <div className="mt-4 grid gap-4 lg:grid-cols-[1.15fr_1fr]">
          <section className="rounded-3xl border border-white/10 bg-white/[0.045] p-5 backdrop-blur-xl sm:p-6">
            <h2 className="font-display text-lg font-extrabold text-white">Gå med i ett race</h2>
            <p className="mt-1 text-xs text-slate-400">Klistra in koden du fick, eller öppna invite-länken.</p>
            <div className="mt-3 flex gap-2">
              <input
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6))}
                placeholder="RUMKOD"
                aria-label="Rumkod"
                className="w-full rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5 text-center font-mono text-sm font-bold tracking-[0.3em] text-white placeholder:tracking-[0.2em] placeholder:text-slate-600 focus:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-400/25"
              />
              <button
                type="button"
                disabled={code.length < 3}
                onClick={() => go(code)}
                className="shrink-0 rounded-xl border border-white/15 bg-white/[0.06] px-5 text-sm font-extrabold text-white transition hover:border-white/30 disabled:opacity-40"
              >
                Gå med
              </button>
            </div>
            {code.length >= 3 && (
              <p className="mt-2 text-xs text-slate-400">
                Bana: {mapFromCode(code).emoji} {mapFromCode(code).name}
              </p>
            )}
          </section>

          <section className="rounded-3xl border border-white/10 bg-white/[0.045] p-5 backdrop-blur-xl sm:p-6">
            <h2 className="font-display text-lg font-extrabold text-white">Kontroller</h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              {[
                ["W / ↑", "Gas"],
                ["S / ↓", "Broms"],
                ["A D / ← →", "Styr"],
                ["Mellanslag", "Drift (släpp för boost)"],
                ["E", "Använd item"],
              ].map(([keys, what]) => (
                <div key={keys} className="flex items-center justify-between gap-2 border-b border-white/[0.06] pb-1.5">
                  <dt className="rounded-md bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-200">
                    {keys}
                  </dt>
                  <dd className="text-slate-400">{what}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
              På mobil finns touch-knappar. Rummet delar samma kod som hosten — alla som öppnar länken hamnar på samma
              grid.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
