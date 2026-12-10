import { useEffect, useRef, useState } from "react";

function lampClick() {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  void ctx.resume().catch(() => {});
  const now = ctx.currentTime;
  const tick = (at: number, gain: number) => {
    const dur = 0.04;
    const n = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, n, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < n; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.0035));
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const hp = ctx.createBiquadFilter();
    hp.type = "highpass";
    hp.frequency.value = 1600;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(gain, at);
    noise.connect(hp);
    hp.connect(ng);
    ng.connect(ctx.destination);
    noise.start(at);
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(240, at);
    osc.frequency.exponentialRampToValueAtTime(80, at + 0.035);
    const og = ctx.createGain();
    og.gain.setValueAtTime(gain * 0.7, at);
    og.gain.exponentialRampToValueAtTime(0.001, at + 0.045);
    osc.connect(og);
    og.connect(ctx.destination);
    osc.start(at);
    osc.stop(at + 0.05);
  };
  tick(now, 0.5);
  tick(now + 0.028, 0.22);
}

export function MonchelEntry({ onReveal, onDone }: { onReveal: () => void; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const darkRef = useRef<HTMLImageElement>(null);
  const monadRef = useRef<HTMLDivElement>(null);
  const phase = useRef<"hold" | "play" | "still" | "out">("hold");
  const [cover, setCover] = useState(true);

  const finish = () => {
    if (phase.current === "out") return;
    phase.current = "out";
    const video = videoRef.current;
    if (video) video.pause();
    root.current?.classList.add("is-out");
    onReveal();
    window.setTimeout(onDone, 1100);
  };

  useEffect(() => {
    const video = videoRef.current;
    const word = wordRef.current;
    let started = false;
    let gleamOn = false;
    let lightsOn = false;
    let subOn = false;
    let gleamTimer = 0;
    const showSub = () => {
      if (subOn || phase.current === "out") return;
      subOn = true;
      phase.current = "still";
      monadRef.current?.classList.add("is-in");
      window.setTimeout(() => finish(), 3000);
    };
    const gleam = () => {
      if (gleamOn) return;
      gleamOn = true;
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (reduce || !word) {
        showSub();
        return;
      }
      word.classList.add("is-gleam");
      window.setTimeout(showSub, 1100);
      gleamTimer = window.setTimeout(showSub, 5400);
    };
    const begin = () => {
      if (started || phase.current !== "hold") return;
      started = true;
      phase.current = "play";
      if (!video) {
        setCover(false);
        gleam();
        return;
      }
      const start = () => {
        try {
          video.pause();
          video.currentTime = 0;
        } catch {
          // Stay on the first frame.
        }
        void video.play().then(() => {
          setCover(false);
          const watch = () => {
            if (phase.current !== "play") return;
            if (video.currentTime >= 2.4 || video.ended) gleam();
            if (video.currentTime >= 2.9 || video.ended) {
              video.pause();
              if (!lightsOn) {
                lightsOn = true;
                darkRef.current?.classList.add("is-on");
                lampClick();
              }
              return;
            }
            requestAnimationFrame(watch);
          };
          requestAnimationFrame(watch);
        }).catch(() => finish());
      };
      if (video.readyState >= 2) start();
      else video.addEventListener("canplay", start, { once: true });
    };
    begin();
    return () => window.clearTimeout(gleamTimer);
  }, []);

  return (
    <div className="monchel-entry" ref={root} onClick={finish}>
      <div className="monchel-intro-lockup">
        <span className="monchel-wordmark" ref={wordRef}>
          <img src="/shellup-wordmark.png" alt="" />
        </span>
        <div className="monchel-intro-stage">
        <video
          ref={videoRef}
          className="monchel-intro-video"
          src="/monchel-intro.mp4"
          muted
          playsInline
          preload="auto"
          onError={finish}
        />
        {cover ? <img className="monchel-intro-poster" src="/monchel-intro-poster-v2.png" alt="" /> : null}
        <img ref={darkRef} className="monchel-shell-dark" src="/monchel-shell-dark.png" alt="" />
      </div>
      <div className="monchel-intro-monad monad-chip" ref={monadRef} aria-hidden="true">
        <span className="monad-powered">Powered by</span>
        <span className="monad-mark font-medium tracking-wide uppercase">
          <img src="/monad-logomark.png" alt="" />
          Monad
        </span>
      </div>
      </div>
    </div>
  );
}
