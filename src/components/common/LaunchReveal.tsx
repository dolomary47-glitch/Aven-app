import { useEffect, useRef, useState } from 'react';

interface LaunchRevealProps {
  onRevealStart: () => void;
  onComplete: () => void;
}

// Timeline milestones in milliseconds (includes 1000ms cold-start settle hold)
const HOLD_END = 1000;
const COALESCE_END = 2400;
const RESOLVE_END = 3250;
const SIGNATURE_END = 4350;
const TOTAL_END = 5050;

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function segment(tMs: number, startMs: number, endMs: number): number {
  if (tMs <= startMs) return 0;
  if (tMs >= endMs) return 1;
  return (tMs - startMs) / (endMs - startMs);
}

function easeOutCubic(x: number): number {
  return 1 - Math.pow(1 - clamp01(x), 3);
}

function easeOutQuart(x: number): number {
  return 1 - Math.pow(1 - clamp01(x), 4);
}

function easeInOutCubic(x: number): number {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeOutBack(x: number): number {
  const t = clamp01(x);
  const c1 = 1.45;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

interface OrbitalPatchConfig {
  id: string;
  // Target node coordinate inside 28x28 SVG viewBox mapped onto 88x88 mark box
  targetX: number;
  targetY: number;
  startAngleDeg: number;
  sweepDeg: number;
  startRadius: number;
  startScale: number;
  baseSize: number;
  gradient: string;
  delayMs: number;
}

// Mapped from BrandMark viewBox (28x28) scaled to 88x88px (factor 88/28 = 3.142857)
const SCALE = 88 / 28;
const CENTER = 14 * SCALE; // 44px

const ORBITAL_PATCHES: OrbitalPatchConfig[] = [
  {
    id: 'lime-top-right',
    targetX: 21.5 * SCALE,
    targetY: 7.5 * SCALE,
    startAngleDeg: -82,
    sweepDeg: 118,
    startRadius: 116,
    startScale: 3.4,
    baseSize: 18,
    gradient: 'radial-gradient(circle, #C8FA6C 10%, #B7F452 55%, rgba(101, 211, 76, 0) 100%)',
    delayMs: 0,
  },
  {
    id: 'cyan-bottom-right',
    targetX: 22.5 * SCALE,
    targetY: 19.5 * SCALE,
    startAngleDeg: 18,
    sweepDeg: 126,
    startRadius: 124,
    startScale: 3.2,
    baseSize: 16,
    gradient: 'radial-gradient(circle, #7DD3FC 10%, #38BDF8 55%, rgba(99, 102, 241, 0) 100%)',
    delayMs: 70,
  },
  {
    id: 'amber-bottom-left',
    targetX: 6.2 * SCALE,
    targetY: 17.8 * SCALE,
    startAngleDeg: 142,
    sweepDeg: 122,
    startRadius: 122,
    startScale: 3.3,
    baseSize: 18,
    gradient: 'radial-gradient(circle, #FCD34D 10%, #F59E0B 52%, rgba(236, 72, 153, 0) 100%)',
    delayMs: 130,
  },
  {
    id: 'core-emerald',
    targetX: CENTER,
    targetY: CENTER,
    startAngleDeg: -145,
    sweepDeg: 145,
    startRadius: 88,
    startScale: 3.6,
    baseSize: 27,
    gradient: 'radial-gradient(circle, #B7F452 10%, #34D399 50%, rgba(14, 165, 233, 0) 100%)',
    delayMs: 40,
  },
];

const WORDMARK_LETTERS = ['A', 'V', 'E', 'N'];

export function LaunchReveal({ onRevealStart, onComplete }: LaunchRevealProps) {
  const [elapsed, setElapsed] = useState(0);
  const [skipping, setSkipping] = useState(false);

  const revealStartedRef = useRef(false);
  const completedRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const triggerRevealStart = () => {
    if (!revealStartedRef.current) {
      revealStartedRef.current = true;
      onRevealStart();
    }
  };

  const triggerComplete = () => {
    if (!completedRef.current) {
      completedRef.current = true;
      triggerRevealStart();
      onComplete();
    }
  };

  const handleSkip = () => {
    if (skipping || completedRef.current) return;
    setSkipping(true);
    triggerRevealStart();
    window.setTimeout(() => triggerComplete(), 280);
  };

  useEffect(() => {
    // Seamless handoff from pre-hydration index.html boot shell
    const bootShell = document.getElementById('aven-boot-shell');
    if (bootShell) {
      bootShell.style.opacity = '0';
      window.setTimeout(() => bootShell.remove(), 220);
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReduced) {
      setElapsed(SIGNATURE_END - 200);
      const t1 = window.setTimeout(() => triggerRevealStart(), 420);
      const t2 = window.setTimeout(() => triggerComplete(), 960);
      return () => {
        window.clearTimeout(t1);
        window.clearTimeout(t2);
      };
    }

    let cancelled = false;
    let startTime = 0;

    const tick = (now: number) => {
      if (cancelled) return;
      if (!startTime) startTime = now;
      const t = now - startTime;
      setElapsed(t);

      if (t >= SIGNATURE_END && !revealStartedRef.current) {
        triggerRevealStart();
      }
      if (t >= TOTAL_END) {
        triggerComplete();
        return;
      }
      rafRef.current = window.requestAnimationFrame(tick);
    };

    const bootRaf = window.requestAnimationFrame(() => {
      const fontsReady = document.fonts?.ready;
      if (fontsReady) {
        Promise.race([
          fontsReady,
          new Promise<void>((res) => window.setTimeout(res, 350)),
        ]).then(() => {
          if (!cancelled) {
            rafRef.current = window.requestAnimationFrame(tick);
          }
        });
      } else if (!cancelled) {
        rafRef.current = window.requestAnimationFrame(tick);
      }
    });

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(bootRaf);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        handleSkip();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skipping]);

  // Normalized progress curves for every choreographed layer
  const holdProgress = segment(elapsed, 0, HOLD_END);
  const resolveT = easeOutCubic(segment(elapsed, 2150, 2950));
  const strutsT = easeOutQuart(segment(elapsed, 2320, 3080));
  const pupilT = easeOutBack(segment(elapsed, 2550, 3150));
  const pulseRingT = easeOutCubic(segment(elapsed, 2450, 3350));
  const signatureT = easeInOutCubic(segment(elapsed, 3100, 3850));
  const exitT = skipping ? 1 : easeInOutCubic(segment(elapsed, SIGNATURE_END, TOTAL_END));

  // Center of mass offset: mark starts centered, then counter-glides left as AVEN opens beside it
  const lockupShiftX = -108 * signatureT;
  const taglineT = easeOutCubic(segment(elapsed, 3420, 4080));

  // Ambient aura strength peaks during coalesce and settles quietly at signature
  const auraCoalesce = easeOutCubic(segment(elapsed, HOLD_END, 2200));
  const auraSettle = easeOutCubic(segment(elapsed, 2350, 3350));
  const auraOpacity = clamp01(0.18 + auraCoalesce * 0.78 - auraSettle * 0.72) * (1 - exitT);
  const auraScale = 0.65 + auraCoalesce * 0.55 - auraSettle * 0.35;

  // Dormant core fades out smoothly as orbital patches converge
  const dormantFadeOut = easeOutCubic(segment(elapsed, HOLD_END, HOLD_END + 480));
  const dormantOpacity = (1 - dormantFadeOut) * (1 - exitT);
  const dormantArcOffset = 68 * (1 - easeInOutCubic(holdProgress));

  return (
    <div
      role="status"
      aria-label="Launching AVEN"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--bg-canvas)] select-none overflow-hidden"
      style={{
        opacity: skipping ? 0 : 1 - exitT,
        transform: skipping || exitT > 0 ? `scale(${1 + exitT * 0.018})` : 'scale(1)',
        transition: skipping ? 'opacity 260ms ease, transform 260ms ease' : undefined,
        pointerEvents: exitT > 0.25 ? 'none' : 'auto',
      }}
    >
      {/* Subtle architectural dot matrix backdrop that gently clears as signature resolves */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          backgroundImage:
            'radial-gradient(circle at center, var(--border-strong) 1px, transparent 1px)',
          backgroundSize: '28px 28px',
          maskImage: 'radial-gradient(circle at center, black 0%, transparent 62%)',
          WebkitMaskImage: 'radial-gradient(circle at center, black 0%, transparent 62%)',
          opacity: clamp01(0.28 - auraSettle * 0.14) * (1 - exitT),
        }}
      />

      {/* Soft atmospheric radial glow behind the coalescence */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute h-[440px] w-[440px] rounded-full"
        style={{
          background:
            'radial-gradient(circle, rgba(183,244,82,0.22) 0%, rgba(56,189,248,0.10) 40%, rgba(168,85,247,0.05) 62%, transparent 76%)',
          transform: `scale(${auraScale})`,
          opacity: auraOpacity,
        }}
      />

      {/* Centered Signature Lockup */}
      <div className="relative flex items-center justify-center">
        {/* Mark container counter-shifts smoothly left so the full signature stays balanced */}
        <div
          className="relative flex items-center justify-center will-change-transform"
          style={{
            width: 88,
            height: 88,
            transform: `translate3d(${lockupShiftX}px, 0, 0)`,
          }}
        >
          {/* Hold-phase calm warm-up arc & lime heartbeat dot (0 -> 1.0s) */}
          {dormantOpacity > 0.01 && (
            <svg
              width={88}
              height={88}
              viewBox="0 0 88 88"
              className="absolute inset-0 pointer-events-none"
              style={{ opacity: dormantOpacity }}
              aria-hidden="true"
            >
              <circle
                cx={CENTER}
                cy={CENTER}
                r={11}
                fill="none"
                stroke="var(--text-muted)"
                strokeWidth="1"
                strokeOpacity="0.28"
                strokeDasharray="68"
                strokeDashoffset={dormantArcOffset}
                strokeLinecap="round"
                transform={`rotate(-90 ${CENTER} ${CENTER})`}
              />
              <circle
                cx={CENTER}
                cy={CENTER}
                r={4.5}
                fill="var(--lime)"
                className="aven-boot-pulse"
              />
            </svg>
          )}

          {/* Orbital Soft Color Patches converging along curved spirals */}
          {ORBITAL_PATCHES.map((patch) => {
            const p = segment(elapsed, HOLD_END + patch.delayMs, COALESCE_END + patch.delayMs * 0.4);
            const move = easeInOutCubic(p);
            const fadeIn = easeOutCubic(segment(elapsed, HOLD_END + patch.delayMs, HOLD_END + patch.delayMs + 340));
            const fadeToDark = easeOutCubic(segment(elapsed, 2240, 2820));

            const radius = patch.startRadius * (1 - move);
            const angleRad = ((patch.startAngleDeg + patch.sweepDeg * move) * Math.PI) / 180;
            const offsetX = Math.cos(angleRad) * radius;
            const offsetY = Math.sin(angleRad) * radius;

            const scale = patch.startScale + (1 - patch.startScale) * move;
            const blurPx = 22 * (1 - move) + 1.2 * (1 - fadeToDark);
            const opacity = fadeIn * (1 - fadeToDark * 0.94);

            // Subtle directional stretch during mid-flight velocity peak
            const velocityPeak = Math.sin(move * Math.PI);
            const stretchX = 1 + velocityPeak * 0.24;
            const stretchY = 1 - velocityPeak * 0.1;
            const tangentDeg = ((angleRad * 180) / Math.PI) + 90;

            return (
              <div
                key={patch.id}
                aria-hidden="true"
                className="absolute rounded-full pointer-events-none will-change-transform"
                style={{
                  width: patch.baseSize,
                  height: patch.baseSize,
                  left: patch.targetX - patch.baseSize / 2,
                  top: patch.targetY - patch.baseSize / 2,
                  background: patch.gradient,
                  opacity,
                  filter: `blur(${blurPx.toFixed(1)}px)`,
                  transform: `translate3d(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px, 0) rotate(${tangentDeg.toFixed(1)}deg) scale(${(scale * stretchX).toFixed(3)}, ${(scale * stretchY).toFixed(3)})`,
                }}
              />
            );
          })}

          {/* Crisp confirmation ripple ring at exact moment gradient resolves dark */}
          {pulseRingT > 0 && pulseRingT < 1 && (
            <div
              aria-hidden="true"
              className="absolute rounded-full pointer-events-none border border-[var(--text-primary)]"
              style={{
                width: 44,
                height: 44,
                left: CENTER - 22,
                top: CENTER - 22,
                opacity: (1 - pulseRingT) * 0.26,
                transform: `scale(${0.6 + pulseRingT * 1.55})`,
              }}
            />
          )}

          {/* Crisp Dark Architectural AVEN BrandMark */}
          <svg
            width={88}
            height={88}
            viewBox="0 0 28 28"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
            className="relative z-10 overflow-visible"
          >
            {/* Vector connector struts drawing outward */}
            <path
              d="M16.8 11.4L19.6 9"
              stroke="var(--text-primary)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeDasharray="6"
              strokeDashoffset={6 * (1 - strutsT)}
              style={{ opacity: strutsT > 0.02 ? 1 : 0 }}
            />
            <path
              d="M17.4 16L20.5 18.2"
              stroke="var(--text-primary)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeDasharray="6"
              strokeDashoffset={6 * (1 - clamp01((strutsT - 0.08) / 0.92))}
              style={{ opacity: strutsT > 0.08 ? 1 : 0 }}
            />
            <path
              d="M10.4 15.5L8.4 16.6"
              stroke="var(--text-primary)"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeDasharray="6"
              strokeDashoffset={6 * (1 - clamp01((strutsT - 0.14) / 0.86))}
              style={{ opacity: strutsT > 0.14 ? 1 : 0 }}
            />

            {/* Nodes crystallizing from condensed gradient into dark architectural circles */}
            {[
              { cx: 14, cy: 14, r: 4.2, delay: 0 },
              { cx: 21.5, cy: 7.5, r: 2.7, delay: 0.08 },
              { cx: 22.5, cy: 19.5, r: 2.2, delay: 0.14 },
              { cx: 6.2, cy: 17.8, r: 2.6, delay: 0.2 },
            ].map((node, idx) => {
              const local = easeOutBack(clamp01((resolveT - node.delay) / (1 - node.delay)));
              const opacity = clamp01((resolveT - node.delay) / 0.35);
              return (
                <circle
                  key={idx}
                  cx={node.cx}
                  cy={node.cy}
                  r={node.r}
                  fill="var(--text-primary)"
                  style={{
                    transformOrigin: `${node.cx}px ${node.cy}px`,
                    transform: `scale(${0.55 + local * 0.45})`,
                    opacity,
                  }}
                />
              );
            })}

            {/* Signature Electric-Lime Center Spark */}
            <circle
              cx="14"
              cy="14"
              r="1.5"
              fill="var(--lime)"
              style={{
                transformOrigin: '14px 14px',
                transform: `scale(${clamp01(pupilT)})`,
                opacity: clamp01(pupilT),
              }}
            />
          </svg>
        </div>

        {/* Staggered Optical Wordmark & Tagline anchored neatly beside the shifted mark */}
        <div
          className="absolute left-1/2 pointer-events-none"
          style={{
            marginLeft: -50,
            width: 224,
            opacity: signatureT > 0.02 ? 1 : 0,
            clipPath: `inset(0 ${((1 - signatureT) * 100).toFixed(2)}% 0 0)`,
          }}
        >
          <div className="whitespace-nowrap">
            <div className="flex items-baseline font-display text-[42px] sm:text-[48px] font-semibold leading-none text-[var(--text-primary)]">
              {WORDMARK_LETTERS.map((ch, idx) => {
                const lt = easeOutCubic(
                  segment(elapsed, 3160 + idx * 75, 3680 + idx * 75)
                );
                return (
                  <span
                    key={ch}
                    className="inline-block will-change-transform"
                    style={{
                      opacity: lt,
                      letterSpacing: `${0.22 - lt * 0.08}em`,
                      transform: `translate3d(0, ${(1 - lt) * 10}px, 0)`,
                      filter: lt < 0.99 ? `blur(${((1 - lt) * 4).toFixed(1)}px)` : 'none',
                    }}
                  >
                    {ch}
                  </span>
                );
              })}
            </div>

            {/* Quiet hairline rule + tagline */}
            <div className="mt-2 flex items-center gap-2">
              <span
                aria-hidden="true"
                className="h-1.5 w-1.5 rounded-full bg-[var(--lime)] shrink-0"
                style={{
                  transform: `scale(${taglineT})`,
                  opacity: taglineT,
                }}
              />
              <span
                className="text-[11.5px] font-medium tracking-[0.03em] text-[var(--text-muted)]"
                style={{
                  opacity: taglineT,
                  transform: `translate3d(0, ${(1 - taglineT) * 5}px, 0)`,
                }}
              >
                A space for everything you build
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Discreet keyboard-accessible Skip */}
      {exitT < 0.1 && (
        <button
          type="button"
          onClick={handleSkip}
          className="fixed bottom-6 right-6 px-3.5 py-1.5 rounded-full text-[11px] font-medium text-[var(--text-muted)] opacity-50 hover:opacity-100 hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)]/80 transition-all"
        >
          Skip
        </button>
      )}
    </div>
  );
}
