export type EmptyIllustrationKind =
  | 'projects'
  | 'drafts'
  | 'tasks'
  | 'notes'
  | 'activity'
  | 'docs'
  | 'files'
  | 'search';

interface EmptyStateIllustrationProps {
  kind: EmptyIllustrationKind;
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_MAP: Record<'sm' | 'md' | 'lg', { width: number; height: number }> = {
  sm: { width: 96, height: 72 },
  md: { width: 136, height: 100 },
  lg: { width: 168, height: 120 },
};

/**
 * Minimal architectural empty-state illustrations tuned to AVEN's design system.
 * Uses CSS theme tokens so every illustration adapts cleanly to light, dark, and
 * blurred-background frosted surfaces with a single quiet lime focal accent.
 */
export function EmptyStateIllustration({
  kind,
  size = 'md',
  className = '',
}: EmptyStateIllustrationProps) {
  const dims = SIZE_MAP[size];

  return (
    <svg
      width={dims.width}
      height={dims.height}
      viewBox="0 0 160 116"
      fill="none"
      aria-hidden="true"
      className={`mx-auto shrink-0 select-none ${className}`}
    >
      {/* Subtle architectural halo backdrop */}
      <ellipse
        cx="80"
        cy="66"
        rx="58"
        ry="34"
        fill="var(--bg-subtle)"
        opacity="0.55"
      />
      {/* Quiet ground baseline */}
      <line
        x1="28"
        y1="98"
        x2="132"
        y2="98"
        stroke="var(--border-strong)"
        strokeWidth="1"
        strokeDasharray="3 4"
        opacity="0.65"
      />

      {kind === 'projects' && (
        <g>
          {/* Back angled card */}
          <rect
            x="30"
            y="34"
            width="64"
            height="48"
            rx="11"
            transform="rotate(-7 30 34)"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1.2"
          />
          {/* Front AVEN notch card */}
          <rect
            x="52"
            y="24"
            width="76"
            height="58"
            rx="13"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.25"
          />
          {/* Cutout corner dot */}
          <circle cx="114" cy="38" r="8.5" fill="var(--lime)" />
          <path
            d="M111.5 40.5L116.5 35.5M116.5 35.5H112.5M116.5 35.5V39.5"
            stroke="var(--lime-ink)"
            strokeWidth="1.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {/* Card inner emblem & lines */}
          <rect x="63" y="35" width="16" height="16" rx="5" fill="var(--bg-subtle)" stroke="var(--border-hairline)" strokeWidth="1" />
          <rect x="63" y="59" width="40" height="4.5" rx="2.25" fill="var(--text-primary)" opacity="0.24" />
          <rect x="63" y="68" width="26" height="3.5" rx="1.75" fill="var(--text-muted)" opacity="0.38" />
        </g>
      )}

      {kind === 'drafts' && (
        <g>
          {/* Back blueprint page */}
          <rect
            x="40"
            y="22"
            width="58"
            height="70"
            rx="10"
            transform="rotate(-6 40 22)"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1.1"
          />
          {/* Main draft blueprint */}
          <path
            d="M62 20H104L118 34V82C118 86.4183 114.418 90 110 90H62C57.5817 90 54 86.4183 54 82V28C54 23.5817 57.5817 20 62 20Z"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.25"
          />
          <path
            d="M104 20V29C104 31.7614 106.239 34 109 34H118"
            stroke="var(--border-strong)"
            strokeWidth="1.2"
          />
          {/* Blueprint section blocks */}
          <rect x="64" y="34" width="28" height="4" rx="2" fill="var(--text-primary)" opacity="0.26" />
          <rect x="64" y="45" width="44" height="14" rx="4" fill="var(--bg-subtle)" stroke="var(--border-hairline)" strokeWidth="1" strokeDasharray="3 2" />
          <rect x="64" y="66" width="38" height="3.5" rx="1.75" fill="var(--text-muted)" opacity="0.4" />
          <rect x="64" y="74" width="24" height="3.5" rx="1.75" fill="var(--text-muted)" opacity="0.3" />
          {/* Lime badge seal */}
          <circle cx="115" cy="79" r="9.5" fill="var(--lime)" />
          <path
            d="M111 79.2L113.8 82L119.2 76.4"
            stroke="var(--lime-ink)"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
      )}

      {kind === 'tasks' && (
        <g>
          {/* Back subtle column */}
          <rect x="36" y="30" width="88" height="58" rx="14" fill="var(--bg-subtle)" stroke="var(--border-strong)" strokeWidth="1" opacity="0.7" />
          {/* Task row 1 (completed with lime check) */}
          <rect x="44" y="24" width="76" height="22" rx="8" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.25" />
          <circle cx="57" cy="35" r="5.5" fill="var(--lime)" />
          <path
            d="M54.5 35.1L56.3 36.9L59.7 33.4"
            stroke="var(--lime-ink)"
            strokeWidth="1.35"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <rect x="68" y="31.5" width="34" height="3.5" rx="1.75" fill="var(--text-primary)" opacity="0.26" />
          <rect x="68" y="37.5" width="20" height="2.5" rx="1.25" fill="var(--text-muted)" opacity="0.35" />
          {/* Task row 2 (open) */}
          <rect x="38" y="52" width="76" height="22" rx="8" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.25" />
          <circle cx="51" cy="63" r="5.2" fill="none" stroke="var(--border-strong)" strokeWidth="1.3" />
          <rect x="62" y="59.5" width="40" height="3.5" rx="1.75" fill="var(--text-primary)" opacity="0.22" />
          <rect x="62" y="65.5" width="24" height="2.5" rx="1.25" fill="var(--text-muted)" opacity="0.32" />
          {/* Subtle floating plus dot */}
          <circle cx="118" cy="76" r="8" fill="var(--accent)" />
          <path d="M118 72.8V79.2M114.8 76H121.2" stroke="var(--accent-fg)" strokeWidth="1.4" strokeLinecap="round" />
        </g>
      )}

      {kind === 'notes' && (
        <g>
          {/* Back sheet */}
          <rect
            x="40"
            y="26"
            width="64"
            height="62"
            rx="12"
            transform="rotate(-8 40 26)"
            fill="var(--bg-subtle)"
            stroke="var(--border-strong)"
            strokeWidth="1.1"
          />
          {/* Main note sheet */}
          <rect
            x="52"
            y="22"
            width="68"
            height="68"
            rx="13"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.25"
          />
          {/* Title highlight line */}
          <rect x="63" y="34" width="32" height="5" rx="2.5" fill="var(--lime)" />
          <rect x="63" y="45" width="46" height="3.5" rx="1.75" fill="var(--text-primary)" opacity="0.22" />
          <rect x="63" y="53" width="40" height="3.5" rx="1.75" fill="var(--text-muted)" opacity="0.34" />
          {/* Mini embedded image card inside note */}
          <rect x="63" y="63" width="46" height="17" rx="5" fill="var(--bg-subtle)" stroke="var(--border-hairline)" strokeWidth="1" />
          <circle cx="72" cy="70" r="2.2" fill="var(--text-muted)" opacity="0.5" />
          <path d="M68 78L75 72L82 77L89 70L98 78" stroke="var(--text-muted)" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" opacity="0.55" />
        </g>
      )}

      {kind === 'activity' && (
        <g>
          <rect x="38" y="24" width="84" height="66" rx="14" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.25" />
          {/* Timeline vertical track */}
          <line x1="56" y1="38" x2="56" y2="76" stroke="var(--border-strong)" strokeWidth="1.3" strokeDasharray="2 3" />
          {/* Row 1 */}
          <circle cx="56" cy="40" r="4.5" fill="var(--lime)" />
          <rect x="68" y="37.5" width="40" height="4.5" rx="2.25" fill="var(--text-primary)" opacity="0.26" />
          {/* Row 2 */}
          <circle cx="56" cy="57" r="3.5" fill="var(--bg-subtle)" stroke="var(--border-strong)" strokeWidth="1.2" />
          <rect x="68" y="55" width="32" height="3.5" rx="1.75" fill="var(--text-muted)" opacity="0.38" />
          {/* Row 3 */}
          <circle cx="56" cy="74" r="3.5" fill="var(--bg-subtle)" stroke="var(--border-strong)" strokeWidth="1.2" />
          <rect x="68" y="72" width="36" height="3.5" rx="1.75" fill="var(--text-muted)" opacity="0.3" />
        </g>
      )}

      {kind === 'docs' && (
        <g>
          {/* Open book spread */}
          <path
            d="M34 30C34 26.6863 36.6863 24 40 24H71C75.9706 24 80 28.0294 80 33V85C80 81.6863 77.3137 79 74 79H40C36.6863 79 34 76.3137 34 73V30Z"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.25"
          />
          <path
            d="M126 30C126 26.6863 123.314 24 120 24H89C84.0294 24 80 28.0294 80 33V85C80 81.6863 82.6863 79 86 79H120C123.314 79 126 76.3137 126 73V30Z"
            fill="var(--bg-surface)"
            stroke="var(--border-strong)"
            strokeWidth="1.25"
          />
          {/* Left page lines */}
          <rect x="44" y="36" width="24" height="4.5" rx="2.25" fill="var(--lime)" />
          <rect x="44" y="47" width="26" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.4" />
          <rect x="44" y="54" width="22" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.32" />
          <rect x="44" y="61" width="25" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.28" />
          {/* Right page diagram placeholder */}
          <rect x="90" y="36" width="26" height="19" rx="4" fill="var(--bg-subtle)" stroke="var(--border-hairline)" strokeWidth="1" />
          <circle cx="98" cy="45.5" r="3" fill="var(--text-muted)" opacity="0.4" />
          <circle cx="109" cy="45.5" r="3" fill="var(--lime)" />
          <line x1="101" y1="45.5" x2="106" y2="45.5" stroke="var(--border-strong)" strokeWidth="1.2" />
          <rect x="90" y="62" width="24" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.36" />
          <rect x="90" y="69" width="17" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.28" />
        </g>
      )}

      {kind === 'files' && (
        <g>
          {/* Editor window frame */}
          <rect x="34" y="24" width="92" height="66" rx="13" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.25" />
          {/* Header divider */}
          <line x1="34" y1="40" x2="126" y2="40" stroke="var(--border-hairline)" strokeWidth="1" />
          <circle cx="45" cy="32" r="2.2" fill="var(--text-muted)" opacity="0.4" />
          <circle cx="53" cy="32" r="2.2" fill="var(--text-muted)" opacity="0.4" />
          <circle cx="61" cy="32" r="2.2" fill="var(--lime)" />
          {/* Explorer divider */}
          <line x1="62" y1="40" x2="62" y2="90" stroke="var(--border-hairline)" strokeWidth="1" />
          {/* File tree bars */}
          <rect x="42" y="49" width="13" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.45" />
          <rect x="45" y="57" width="10" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.3" />
          <rect x="45" y="65" width="12" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.3" />
          {/* Code bracket emblem */}
          <path d="M84 56L77 63L84 70" stroke="var(--text-primary)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.35" />
          <path d="M104 56L111 63L104 70" stroke="var(--text-primary)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" opacity="0.35" />
          <line x1="97" y1="53" x2="91" y2="73" stroke="var(--lime)" strokeWidth="2" strokeLinecap="round" />
        </g>
      )}

      {kind === 'search' && (
        <g>
          {/* Quiet result rows behind lens */}
          <rect x="34" y="28" width="84" height="16" rx="8" fill="var(--bg-surface)" stroke="var(--border-hairline)" strokeWidth="1" />
          <rect x="44" y="34.5" width="38" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.32" />
          <rect x="34" y="50" width="76" height="16" rx="8" fill="var(--bg-surface)" stroke="var(--border-hairline)" strokeWidth="1" />
          <rect x="44" y="56.5" width="30" height="3" rx="1.5" fill="var(--text-muted)" opacity="0.26" />
          {/* Magnifier lens */}
          <circle cx="96" cy="58" r="20" fill="var(--bg-surface)" stroke="var(--border-strong)" strokeWidth="1.5" />
          <circle cx="96" cy="58" r="13.5" fill="var(--bg-subtle)" opacity="0.65" />
          <circle cx="91" cy="53" r="3" fill="var(--lime)" />
          <path d="M111 73L122 84" stroke="var(--accent)" strokeWidth="4" strokeLinecap="round" />
        </g>
      )}
    </svg>
  );
}
