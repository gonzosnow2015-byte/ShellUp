import { useEffect, useRef, useState } from "react";

export function MonchelEntry({ onReveal, onDone }: { onReveal: () => void; onDone: () => void }) {
  const root = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const monadRef = useRef<HTMLDivElement>(null);
  const phase = useRef<"hold" | "play" | "still" | "black" | "out">("hold");
  const [cover, setCover] = useState(true);

  const finish = () => {
    if (phase.current === "black" || phase.current === "out") return;
    phase.current = "black";
    const video = videoRef.current;
    if (video) video.pause();
    root.current?.classList.add("is-black");
    window.setTimeout(() => {
      phase.current = "out";
      root.current?.classList.add("is-out");
      onReveal();
      window.setTimeout(onDone, 1100);
    }, 1000);
  };

  useEffect(() => {
    const video = videoRef.current;
    const timer = window.setTimeout(() => {
      if (phase.current !== "hold") return;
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
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div className="monchel-entry" ref={root} onClick={finish}>
      <div className="monchel-intro-frame">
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
        <div className="monchel-intro-monad monad-chip" ref={monadRef} aria-hidden="true">
          <span className="monad-powered">Powered by</span>
          <span className="monad-mark font-medium tracking-wide uppercase">
            <img src="/monad-logomark.png" alt="" />
            Monad
          </span>
        </div>
      </div>
      </div>
    </div>
  );
}
