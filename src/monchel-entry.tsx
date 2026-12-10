import { useEffect, useRef, useState } from "react";

const SECOND_CLICK = 0.83;

function makeLamp() {
  const audio = new Audio("/lamp-click.wav");
  audio.preload = "auto";
  audio.volume = 1;
  let live = false;
  const arm = () => {
    if (live) return;
    audio.muted = true;
    void audio.play().then(() => {
      if (live) return;
      audio.pause();
      try {
        audio.currentTime = 0;
      } catch {
        // Metadata not ready yet.
      }
      audio.muted = false;
    }).catch(() => {
      audio.muted = false;
    });
  };
  if (audio.readyState >= 2) arm();
  else audio.addEventListener("canplay", arm, { once: true });
  return () => {
    live = true;
    audio.muted = false;
    audio.volume = 1;
    try {
      audio.currentTime = 0;
    } catch {
      // Starts from the beginning anyway.
    }
    void audio.play().catch(() => {});
  };
}

export function MonchelEntry({ onReveal, onDone }: { onReveal: () => void; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
  const darkRef = useRef<HTMLImageElement>(null);
  const litRef = useRef<HTMLImageElement>(null);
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
    const playLamp = makeLamp();
    let started = false;
    let gleamOn = false;
    let lightsOn = false;
    let subOn = false;
    let gleamTimer = 0;
    let lightTimer = 0;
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
        video.volume = 1;
        const watch = () => {
          if (phase.current === "out") return;
          if (video.currentTime >= 2.4 || video.ended) gleam();
          if ((video.currentTime >= 2.9 || video.ended) && !lightsOn) {
            lightsOn = true;
            litRef.current?.classList.add("is-on");
            if (video.muted) playLamp();
            lightTimer = window.setTimeout(() => {
              darkRef.current?.classList.add("is-on");
            }, SECOND_CLICK * 1000);
            window.setTimeout(() => {
              if (phase.current !== "out") video.pause();
            }, 1600);
            return;
          }
          requestAnimationFrame(watch);
        };
        let going = false;
        const run = () => {
          if (going || phase.current === "out") return;
          going = true;
          setCover(false);
          requestAnimationFrame(watch);
        };
        const muted = () => {
          video.muted = true;
          void video.play().then(run).catch(() => finish());
        };
        video.muted = false;
        const kick = video.play();
        const stall = window.setTimeout(() => {
          if (!going) muted();
        }, 400);
        void kick.then(() => {
          window.clearTimeout(stall);
          run();
        }).catch(() => {
          window.clearTimeout(stall);
          muted();
        });
      };
      if (video.readyState >= 2) start();
      else video.addEventListener("canplay", start, { once: true });
    };
    begin();
    return () => {
      window.clearTimeout(gleamTimer);
      window.clearTimeout(lightTimer);
    };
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
          src="/monchel-intro-lamp.mp4"
          playsInline
          preload="auto"
          onError={finish}
        />
        {cover ? <img className="monchel-intro-poster" src="/monchel-intro-poster-v2.png" alt="" /> : null}
        <img ref={litRef} className="monchel-shell-dark" src="/monchel-shell-lit.png" alt="" />
        <img ref={darkRef} className="monchel-shell-dark is-off" src="/monchel-shell-dark.png" alt="" />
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
