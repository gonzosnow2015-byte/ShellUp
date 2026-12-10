import { useEffect, useRef, useState } from "react";

export function MonchelEntry({ onReveal, onDone }: { onReveal: () => void; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const wordRef = useRef<HTMLSpanElement>(null);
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
    const begin = () => {
      if (started || phase.current !== "hold") return;
      started = true;
      phase.current = "play";
      if (!video) {
        setCover(false);
        finish();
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
            if (video.currentTime >= 2.9) {
              video.pause();
              phase.current = "still";
              monadRef.current?.classList.add("is-in");
              window.setTimeout(() => finish(), 3000);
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
    const onSweepEnd = (event: AnimationEvent) => {
      if (event.animationName !== "word-sweep") return;
      begin();
    };
    word?.addEventListener("animationend", onSweepEnd);
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const timer = window.setTimeout(begin, reduce ? 2000 : 6000);
    return () => {
      word?.removeEventListener("animationend", onSweepEnd);
      window.clearTimeout(timer);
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
          src="/monchel-intro.mp4"
          muted
          playsInline
          preload="auto"
          onEnded={() => {
            if (phase.current === "play") finish();
          }}
          onError={finish}
        />
        {cover ? <img className="monchel-intro-poster" src="/monchel-intro-poster-v2.png" alt="" /> : null}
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
