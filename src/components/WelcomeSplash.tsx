import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';

interface WelcomeSplashProps {
  onDone: () => void;
}

const SPLASH_DURATION_MS = 2800;
const FADE_DURATION_MS = 420;

export const SanviLogoMark: React.FC<{ className?: string }> = ({
  className = 'h-6 w-6',
}) => {
  const [srcIndex, setSrcIndex] = useState(0);
  const sources = ['/logo.png', '/icon.png', '/assets/aistudio/1797000247936_6386ac87.png'];

  if (srcIndex >= sources.length) {
    return (
      <svg
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="SanviBoard logo"
        className={className}
      >
        <rect width="64" height="64" rx="14" fill="#0B132B" />
        <rect
          x="5"
          y="5"
          width="54"
          height="54"
          rx="11"
          stroke="#38BDF8"
          strokeWidth="3"
        />
        <path
          d="M20 44L26 24L44 18L38 36L20 44Z"
          fill="#38BDF8"
          fillOpacity="0.22"
          stroke="#38BDF8"
          strokeWidth="3"
          strokeLinejoin="round"
        />
        <circle cx="32" cy="31" r="3.5" fill="#F8FAFC" />
      </svg>
    );
  }

  return (
    <img
      src={sources[srcIndex]}
      alt="SanviBoard"
      referrerPolicy="no-referrer"
      onError={() => setSrcIndex((i) => i + 1)}
      className={className}
    />
  );
};

export const WelcomeSplash: React.FC<WelcomeSplashProps> = ({ onDone }) => {
  const [fadingOut, setFadingOut] = useState(false);
  const [progress, setProgress] = useState(4);
  const [bgIndex, setBgIndex] = useState(0);
  const bgSources = [
    '/welcome-bg.jpg',
    '/logo.png',
    '/assets/aistudio/1797000247936_6386ac87.png',
  ];

  useEffect(() => {
    // Remove the static pre-React HTML boot splash seamlessly on mount
    const bootEl = document.getElementById('sanvi-boot-splash');
    if (bootEl && bootEl.parentNode) {
      bootEl.parentNode.removeChild(bootEl);
    }

    const startTime = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const pct = Math.min(100, Math.max(4, (elapsed / SPLASH_DURATION_MS) * 100));
      setProgress(pct);
      if (elapsed < SPLASH_DURATION_MS) {
        rafId = requestAnimationFrame(tick);
      }
    };
    rafId = requestAnimationFrame(tick);

    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, SPLASH_DURATION_MS);

    const doneTimer = window.setTimeout(() => {
      onDone();
    }, SPLASH_DURATION_MS + FADE_DURATION_MS);

    return () => {
      cancelAnimationFrame(rafId);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onDone]);

  const handleEnterNow = () => {
    if (fadingOut) return;
    setProgress(100);
    setFadingOut(true);
    window.setTimeout(() => {
      onDone();
    }, FADE_DURATION_MS);
  };

  return (
    <div
      style={{
        backgroundColor: '#0B132B',
        zIndex: 10050,
        transitionDuration: `${FADE_DURATION_MS}ms`,
      }}
      className={`fixed inset-0 z-[10050] flex flex-col items-center justify-center overflow-hidden px-6 text-center text-white transition-opacity ease-out select-none ${
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Centered Background Reference Photo Watermark (/welcome-bg.jpg with fallback to /logo.png) */}
      {bgIndex < bgSources.length && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden"
        >
          <img
            src={bgSources[bgIndex]}
            alt=""
            referrerPolicy="no-referrer"
            onError={() => setBgIndex((i) => i + 1)}
            style={{ opacity: 0.18 }}
            className="h-[78vmin] w-[78vmin] max-h-[680px] max-w-[680px] rounded-[3rem] object-cover object-center"
          />
        </div>
      )}

      {/* Subtle Radial Vignette Fade blending watermark smoothly into #0B132B */}
      <div
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(circle at 50% 50%, rgba(11, 19, 43, 0.08) 0%, rgba(11, 19, 43, 0.45) 48%, rgba(11, 19, 43, 0.92) 76%, #0B132B 100%)',
        }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Centered Foreground Branded Content */}
      <div className="relative z-10 flex max-w-xl flex-col items-center">
        {/* Exact Requested Welcome Message */}
        <h1
          style={{ textShadow: '0 2px 18px rgba(11, 19, 43, 0.85)' }}
          className="max-w-lg text-balance text-2xl font-bold leading-snug tracking-tight text-white sm:text-3xl"
        >
          Welcome to SanviBoard Teaching App developed by Sonu Rajput
        </h1>

        {/* Sleek 2.8s Progress Bar */}
        <div className="mt-7 w-full max-w-xs">
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/15">
            <div
              style={{
                width: `${progress}%`,
                background: 'linear-gradient(90deg, #38BDF8 0%, #2DD4BF 100%)',
              }}
              className="h-full rounded-full transition-[width] duration-75 ease-linear"
            />
          </div>
        </div>

        {/* Immediate Entry CTA */}
        <button
          type="button"
          onClick={handleEnterNow}
          className="mt-7 inline-flex h-11 items-center gap-2 rounded-xl bg-sky-500 px-6 text-sm font-semibold text-slate-950 shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400 active:scale-[0.98]"
        >
          <span>Start</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};
