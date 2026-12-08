import React, { useEffect, useState } from 'react';

interface SplashScreenProps {
  onComplete: () => void;
}

export function SplashScreen({ onComplete }: SplashScreenProps) {
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const fadeDelay = reducedMotion ? 260 : 1820;
    const endDelay = reducedMotion ? 520 : 2160;

    const fadeTimer = window.setTimeout(() => {
      setFadingOut(true);
    }, fadeDelay);

    const doneTimer = window.setTimeout(() => {
      onComplete();
    }, endDelay);

    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, [onComplete]);

  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 z-[100] flex items-center justify-center bg-white dark:bg-[#080808] transition-opacity duration-300 ease-out select-none pointer-events-auto ${
        fadingOut ? 'opacity-0 pointer-events-none' : 'opacity-100'
      }`}
    >
      <div
        className={`w-36 h-36 sm:w-44 sm:h-44 transition-transform duration-300 ease-out ${
          fadingOut ? 'scale-[1.03]' : 'scale-100'
        }`}
      >
        <svg
          viewBox="0 0 1000 1000"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          className="w-full h-full overflow-visible text-[#080808] dark:text-white"
        >
          {/* Outer Speech Bubble Contour — continuous closed path drawn smoothly */}
          <path
            d="M 505 162 C 742 162 826 205 836 462 C 844 688 806 782 548 784 C 464 785 385 782 342 782 C 296 812 222 848 176 838 C 164 835 164 812 174 776 C 184 740 185 708 184 652 C 180 578 178 518 182 430 C 188 214 274 162 505 162 Z"
            pathLength={100}
            stroke="currentColor"
            strokeWidth={60}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="blou-splash-contour"
          />

          {/* Inner Emoji Face — fades/scales in once contour completes (no rotation) */}
          <g className="blou-splash-emoji">
            {/* Solid face disc */}
            <circle cx="500" cy="474" r="206" fill="currentColor" />

            {/* Facial features in inverted contrast (white in light mode, black in dark mode) */}
            <g className="text-white dark:text-[#080808]">
              {/* Left eyebrow (expressive raised curve) */}
              <path
                d="M 358 424 Q 376 364 434 366"
                stroke="currentColor"
                strokeWidth={22}
                strokeLinecap="round"
                fill="none"
              />

              {/* Right eyebrow (gently dips during the wink) */}
              <path
                d="M 556 404 Q 608 403 656 426"
                stroke="currentColor"
                strokeWidth={18}
                strokeLinecap="round"
                fill="none"
                className="blou-splash-brow-wink"
              />

              {/* Left eye (open) */}
              <ellipse cx="424" cy="474" rx="19" ry="24" fill="currentColor" />

              {/* Right eye — Open state before & after wink */}
              <ellipse
                cx="584"
                cy="472"
                rx="19"
                ry="24"
                fill="currentColor"
                className="blou-splash-eye-open"
              />

              {/* Right eye — Closed wink arc matching the official BLOU logo */}
              <path
                d="M 548 478 Q 584 446 620 478"
                stroke="currentColor"
                strokeWidth={13}
                strokeLinecap="round"
                fill="none"
                className="blou-splash-eye-wink"
              />

              {/* Smile */}
              <path
                d="M 442 574 Q 504 610 556 562"
                stroke="currentColor"
                strokeWidth={12}
                strokeLinecap="round"
                fill="none"
              />
            </g>
          </g>
        </svg>
      </div>
    </div>
  );
}
