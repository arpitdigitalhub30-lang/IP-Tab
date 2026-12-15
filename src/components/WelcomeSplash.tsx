import React, { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';

interface WelcomeSplashProps {
  onDone: () => void;
}

const SPLASH_DURATION_MS = 3000;
const FADE_DURATION_MS = 420;

export const SanviLogoMark: React.FC<{ className?: string }> = ({
  className = 'h-6 w-6',
}) => {
  const [srcIndex, setSrcIndex] = useState(0);
  const sources = ['/logo.png', '/icon.png'];

  if (srcIndex >= sources.length) {
    return (
      <svg
        viewBox="0 0 128 128"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        aria-label="SanviBoard logo"
        className={className}
      >
        <defs>
          <linearGradient id="sanviBg" x1="0" y1="0" x2="128" y2="128" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#162447" />
            <stop offset="100%" stopColor="#0B132B" />
          </linearGradient>
          <linearGradient id="sanviAccent" x1="24" y1="24" x2="104" y2="104" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#38BDF8" />
            <stop offset="100%" stopColor="#FBBF24" />
          </linearGradient>
        </defs>
        <rect width="128" height="128" rx="28" fill="url(#sanviBg)" />
        <rect
          x="8"
          y="8"
          width="112"
          height="112"
          rx="22"
          stroke="url(#sanviAccent)"
          strokeWidth="4"
          strokeOpacity="0.85"
        />
        <path
          d="M36 90L49 48L92 36L78 76L36 90Z"
          fill="#38BDF8"
          fillOpacity="0.18"
          stroke="#38BDF8"
          strokeWidth="5"
          strokeLinejoin="round"
        />
        <path
          d="M36 90L62 64"
          stroke="#FBBF24"
          strokeWidth="4.5"
          strokeLinecap="round"
        />
        <circle cx="66" cy="60" r="6" fill="#FFFFFF" />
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
        background: 'radial-gradient(circle at top, #162447 0%, #0B132B 70%, #060B19 100%)',
        zIndex: 10050,
        transitionDuration: `${FADE_DURATION_MS}ms`,
      }}
      className={`sanvi-fullscreen-shell z-[10050] flex flex-col items-center justify-center overflow-hidden px-5 py-6 text-center text-white transition-opacity ease-out select-none ${
        fadingOut ? 'pointer-events-none opacity-0' : 'opacity-100'
      }`}
    >
      {/* Subtle Ambient Top Spotlight Glow */}
      <div
        aria-hidden="true"
        style={{
          background:
            'radial-gradient(ellipse 65% 42% at 50% 18%, rgba(56, 189, 248, 0.14) 0%, rgba(11, 19, 43, 0) 72%)',
        }}
        className="pointer-events-none absolute inset-0"
      />

      {/* Centered Responsive Foreground Content (Fits Mobile, TV, Laptop & 65" Panel without scrolling) */}
      <div
        style={{ gap: 'clamp(8px, 1.6vmin, 16px)' }}
        className="relative z-10 flex w-full max-w-4xl flex-col items-center"
      >
        {/* 1. Prominent Logo Badge Clearly at the TOP CENTER */}
        <div
          style={{
            width: 'clamp(88px, 13vmin, 145px)',
            height: 'clamp(88px, 13vmin, 145px)',
            borderRadius: '24px',
            boxShadow: '0 0 35px rgba(56, 189, 248, 0.35)',
            border: '1.5px solid rgba(56, 189, 248, 0.38)',
            backgroundColor: '#0B132B',
            marginBottom: 'clamp(4px, 1vmin, 10px)',
          }}
          className="flex shrink-0 items-center justify-center overflow-hidden"
        >
          <SanviLogoMark className="h-full w-full object-cover" />
        </div>

        {/* Line 1: Main Brand Title */}
        <h1
          style={{
            fontSize: 'clamp(2rem, 5vmin, 3.8rem)',
            lineHeight: 1.08,
            letterSpacing: '-0.025em',
            textShadow: '0 4px 24px rgba(6, 11, 25, 0.7)',
          }}
          className="font-extrabold tracking-tight"
        >
          <span style={{ color: '#FFFFFF' }}>Sanvi</span>
          <span style={{ color: '#38BDF8' }}>Board</span>
        </h1>

        {/* Line 2: Welcome Line */}
        <p
          style={{
            fontSize: 'clamp(1.05rem, 2.5vmin, 1.9rem)',
            lineHeight: 1.2,
            letterSpacing: '0.14em',
          }}
          className="font-bold uppercase"
        >
          <span style={{ color: '#FBBF24' }}>WELCOME TO </span>
          <span style={{ color: '#E0F2FE' }}>SANVIBOARD</span>
        </p>

        {/* Line 3: English Tagline */}
        <p
          style={{
            fontSize: 'clamp(0.95rem, 2vmin, 1.45rem)',
            lineHeight: 1.35,
            color: '#CBD5E1',
          }}
          className="font-medium"
        >
          <span>Your </span>
          <span style={{ color: '#34D399' }} className="font-semibold">
            Smart Digital
          </span>
          <span> Teaching Board</span>
        </p>

        {/* Line 4: Hindi Slogan in Frosted Dark-Glass Pill */}
        <div
          style={{
            fontSize: 'clamp(1.05rem, 2.3vmin, 1.7rem)',
            lineHeight: 1.35,
            color: '#FDE047',
            background: 'rgba(255, 255, 255, 0.06)',
            border: '1px solid rgba(253, 224, 71, 0.3)',
            padding: '6px 20px',
            borderRadius: '999px',
          }}
          className="font-bold backdrop-blur-md"
        >
          अब पढ़ाना होगा और भी आसान
        </div>

        {/* Line 5: Developer Credit */}
        <p
          style={{
            fontSize: 'clamp(0.8rem, 1.5vmin, 1.1rem)',
            lineHeight: 1.35,
            marginTop: 'clamp(2px, 0.6vmin, 6px)',
          }}
          className="flex flex-wrap items-center justify-center gap-1.5"
        >
          <span style={{ color: '#94A3B8' }} className="font-medium">
            Developed by
          </span>
          <span
            style={{ color: '#FBBF24', letterSpacing: '0.08em' }}
            className="font-bold uppercase"
          >
            SONU RAJPUT
          </span>
        </p>

        {/* Compact Instant Entry CTA */}
        <button
          type="button"
          onClick={handleEnterNow}
          style={{ marginTop: 'clamp(8px, 1.4vmin, 16px)' }}
          className="inline-flex h-10 items-center gap-2 rounded-full border border-sky-400/40 bg-sky-500/95 px-5 text-xs font-bold text-slate-950 shadow-lg shadow-sky-500/25 transition-all hover:bg-sky-400 active:scale-[0.98] sm:h-11 sm:px-6 sm:text-sm"
        >
          <span>Start Teaching</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Slim Cyan-to-Gold Animated 3-Second Loading Bar at Bottom */}
      <div
        style={{
          bottom: 'clamp(16px, 3vmin, 32px)',
          width: 'clamp(180px, 36vw, 360px)',
        }}
        className="absolute left-1/2 z-10 -translate-x-1/2"
      >
        <div className="h-1 w-full overflow-hidden rounded-full bg-white/15">
          <div
            style={{
              width: `${progress}%`,
              background: 'linear-gradient(90deg, #38BDF8 0%, #FBBF24 100%)',
            }}
            className="h-full rounded-full transition-[width] duration-75 ease-linear"
          />
        </div>
      </div>
    </div>
  );
};
