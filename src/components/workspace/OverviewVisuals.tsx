export interface ChartSegment {
  key: string;
  label: string;
  value: number;
  color: string;
  displayValue?: string;
  pct?: number;
}

export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return count === 1 ? singular : plural;
}

interface ProgressRingProps {
  pct: number;
  size?: number;
  strokeWidth?: number;
  trackColor?: string;
  fillColor?: string;
  className?: string;
}

export function ProgressRing({
  pct,
  size = 44,
  strokeWidth = 5,
  trackColor = 'rgba(17, 20, 24, 0.14)',
  fillColor = 'var(--lime-ink)',
  className = '',
}: ProgressRingProps) {
  const clamped = Math.max(0, Math.min(100, pct));
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped / 100);

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      className={`shrink-0 -rotate-90 ${className}`}
      aria-hidden="true"
    >
      <circle
        cx={size / 2}
        cy={size / 2}
        r={r}
        fill="none"
        stroke={trackColor}
        strokeWidth={strokeWidth}
      />
      {clamped > 0 && (
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={fillColor}
          strokeWidth={strokeWidth}
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
          className="transition-[stroke-dashoffset] duration-300"
        />
      )}
    </svg>
  );
}

interface MiniDonutChartProps {
  segments: ChartSegment[];
  size?: number;
  strokeWidth?: number;
  centerLabel?: string;
}

export function MiniDonutChart({
  segments,
  size = 64,
  strokeWidth = 9,
  centerLabel,
}: MiniDonutChartProps) {
  const nonZero = segments.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const gap = nonZero.length > 1 ? 2.4 : 0;

  let accum = 0;

  return (
    <div className="relative inline-flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="var(--bg-subtle)"
          strokeWidth={strokeWidth}
          strokeDasharray={total === 0 ? '4 4' : undefined}
        />
        {total > 0 &&
          nonZero.map((seg) => {
            const rawLen = (seg.value / total) * c;
            const segLen = Math.max(0.5, rawLen - gap);
            const dashOffset = -accum;
            accum += rawLen;
            return (
              <circle
                key={seg.key}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={seg.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${segLen} ${c}`}
                strokeDashoffset={dashOffset}
                className="transition-all duration-300"
              />
            );
          })}
      </svg>
      {centerLabel !== undefined && (
        <span className="absolute inset-0 flex items-center justify-center font-display text-[13px] font-semibold text-[var(--text-primary)] tabular-nums">
          {centerLabel}
        </span>
      )}
    </div>
  );
}

interface StackedCompositionBarProps {
  segments: ChartSegment[];
  heightClass?: string;
  gapClass?: string;
  hoveredKey?: string | null;
  onHoverKey?: (key: string | null) => void;
  onSelectKey?: (key: string) => void;
  emptyLabel?: string;
}

export function StackedCompositionBar({
  segments,
  heightClass = 'h-3',
  gapClass = 'gap-[3px]',
  hoveredKey,
  onHoverKey,
  onSelectKey,
  emptyLabel,
}: StackedCompositionBarProps) {
  const nonZero = segments.filter((s) => s.value > 0);
  const total = nonZero.reduce((sum, s) => sum + s.value, 0);

  if (total === 0) {
    return (
      <div
        className={`w-full ${heightClass} rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--bg-canvas)]/70 flex items-center justify-center`}
        title={emptyLabel || 'No items yet'}
      />
    );
  }

  return (
    <div className={`w-full ${heightClass} flex items-stretch ${gapClass} rounded-full overflow-hidden`}>
      {nonZero.map((seg) => {
        const share = (seg.value / total) * 100;
        const isDimmed = hoveredKey != null && hoveredKey !== seg.key;
        const InteractiveTag = onSelectKey ? 'button' : 'div';
        return (
          <InteractiveTag
            key={seg.key}
            {...(onSelectKey ? { type: 'button' as const, onClick: () => onSelectKey(seg.key) } : {})}
            onMouseEnter={onHoverKey ? () => onHoverKey(seg.key) : undefined}
            onMouseLeave={onHoverKey ? () => onHoverKey(null) : undefined}
            title={`${seg.label}: ${seg.displayValue ?? seg.value} (${Math.round(share)}%)`}
            style={{
              width: `${share}%`,
              backgroundColor: seg.color,
            }}
            className={`h-full first:rounded-l-full last:rounded-r-full rounded-[3px] transition-all duration-200 ${
              isDimmed ? 'opacity-25' : 'opacity-100'
            } ${onSelectKey ? 'cursor-pointer' : ''}`}
          />
        );
      })}
    </div>
  );
}

interface MiniHistogramProps {
  values: number[];
  colors?: string[];
  height?: number;
  emptyBars?: number;
  highlightLast?: boolean;
}

export function MiniHistogram({
  values,
  colors,
  height = 24,
  emptyBars = 8,
  highlightLast = true,
}: MiniHistogramProps) {
  const hasValues = values.length > 0 && values.some((v) => v > 0);

  if (!hasValues) {
    return (
      <div className="flex items-end gap-[3px] w-full" style={{ height }} aria-hidden="true">
        {Array.from({ length: emptyBars }).map((_, idx) => (
          <span
            key={idx}
            className="flex-1 h-[3px] rounded-full bg-[var(--border-strong)]/60"
          />
        ))}
      </div>
    );
  }

  const max = Math.max(...values, 1);

  return (
    <div className="flex items-end gap-[3px] w-full" style={{ height }} aria-hidden="true">
      {values.map((v, idx) => {
        const isLast = highlightLast && idx === values.length - 1;
        const barColor = colors?.[idx] ?? (isLast ? 'var(--lime)' : 'var(--accent)');
        const barHeight = v > 0 ? Math.max(20, Math.round((v / max) * 100)) : 8;
        return (
          <span
            key={idx}
            style={{
              height: `${barHeight}%`,
              backgroundColor: v > 0 ? barColor : 'var(--border-strong)',
            }}
            className={`flex-1 rounded-[3px] transition-all duration-300 ${
              v === 0 ? 'opacity-35' : isLast && !colors ? '' : 'opacity-80'
            }`}
          />
        );
      })}
    </div>
  );
}

interface TrueScaleMeterProps {
  pct: number;
  color: string;
  isLightColor?: boolean;
}

export function TrueScaleMeter({ pct, color, isLightColor = false }: TrueScaleMeterProps) {
  const clamped = Math.max(0, Math.min(100, pct));
  const isEmpty = clamped === 0;

  return (
    <div className="flex items-stretch gap-2 w-full">
      {/* Main 0–100% framed gauge */}
      <div
        className={`relative flex-1 h-[76px] rounded-[8px] overflow-hidden flex items-end ${
          isEmpty
            ? 'border border-dashed border-[var(--border-strong)] bg-[var(--bg-surface)]/45 items-center justify-center'
            : 'border border-[var(--border-hairline)] bg-[var(--bg-surface)]'
        }`}
      >
        {/* Subtle 25 / 50 / 75% reference guide lines */}
        {!isEmpty && (
          <>
            <span className="absolute inset-x-0 bottom-[25%] border-t border-dashed border-[var(--border-hairline)] pointer-events-none" />
            <span className="absolute inset-x-0 bottom-[50%] border-t border-dashed border-[var(--border-hairline)] pointer-events-none" />
            <span className="absolute inset-x-0 bottom-[75%] border-t border-dashed border-[var(--border-hairline)] pointer-events-none" />
          </>
        )}

        {isEmpty ? (
          <span className="text-[11px] font-medium text-[var(--text-muted)] tracking-wide">
            Empty
          </span>
        ) : (
          <div
            className="relative w-full transition-all duration-300 rounded-b-[7px]"
            style={{
              height: `${Math.max(4, clamped)}%`,
              backgroundColor: color,
            }}
          >
            {/* Hatch pattern over the true-height bar for tactile architectural depth */}
            <div
              className={`absolute inset-0 pointer-events-none ${
                isLightColor ? 'hatch-overlay' : 'hatch-overlay-light'
              }`}
            />
            {/* Crisp solid top edge marker so exact level is unmistakable */}
            <div
              className="absolute inset-x-0 top-0 h-[2px] opacity-35 pointer-events-none"
              style={{ backgroundColor: isLightColor ? 'var(--lime-ink)' : '#F7F9FA' }}
            />
          </div>
        )}
      </div>

      {/* Tiny quiet scale ticks so 0 / 50 / 100% is instantly readable */}
      <div className="hidden sm:flex flex-col justify-between py-0.5 text-[9px] font-mono leading-none text-[var(--text-muted)]/75 select-none tabular-nums">
        <span>100</span>
        <span>50</span>
        <span>0</span>
      </div>
    </div>
  );
}
