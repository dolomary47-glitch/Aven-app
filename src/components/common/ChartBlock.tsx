interface ChartBlockProps {
  code: string;
}

interface DataPoint {
  label: string;
  value: number;
}

interface ParsedChart {
  type: 'bar' | 'line' | 'pie';
  title?: string;
  data: DataPoint[];
}

const PALETTE = ['#B7F452', '#3B82F6', '#8B5CF6', '#F59E0B', '#EC4899', '#10B981', '#06B6D4'];

function parseChartBlock(raw: string): ParsedChart | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // Try JSON format first
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed) as {
        type?: string;
        title?: string;
        data?: Array<{ label?: string; value?: number }>;
      };
      const type = obj.type === 'line' || obj.type === 'pie' ? obj.type : 'bar';
      const data = Array.isArray(obj.data)
        ? obj.data
            .map((d) => ({ label: String(d.label ?? ''), value: Number(d.value ?? 0) }))
            .filter((d) => d.label && Number.isFinite(d.value))
        : [];
      if (data.length > 0) return { type, title: obj.title, data };
    } catch {
      return null;
    }
  }

  // Fallback friendly line syntax:
  // type: bar | line | pie
  // title: Optional Title
  // Label: 42
  const lines = trimmed.split('\n').map((l) => l.trim()).filter(Boolean);
  let type: ParsedChart['type'] = 'bar';
  let title: string | undefined;
  const data: DataPoint[] = [];

  for (const line of lines) {
    const match = line.match(/^([^:]+):\s*(.+)$/);
    if (!match) continue;
    const key = match[1].trim();
    const val = match[2].trim();
    if (key.toLowerCase() === 'type' && (val === 'bar' || val === 'line' || val === 'pie')) {
      type = val;
    } else if (key.toLowerCase() === 'title') {
      title = val;
    } else {
      const num = Number(val);
      if (Number.isFinite(num)) data.push({ label: key, value: num });
    }
  }

  if (data.length === 0) return null;
  return { type, title, data };
}

export function ChartBlock({ code }: ChartBlockProps) {
  const parsed = parseChartBlock(code);

  if (!parsed) {
    return (
      <div className="my-4 rounded-xl border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs space-y-1">
        <div className="font-semibold text-amber-700 dark:text-amber-300">Chart format hint</div>
        <div className="font-mono text-[11px] text-[var(--text-secondary)]">
          Use lines like <span className="font-semibold">type: bar</span>,{' '}
          <span className="font-semibold">Q1: 24</span>, <span className="font-semibold">Q2: 48</span>
        </div>
      </div>
    );
  }

  const maxVal = Math.max(...parsed.data.map((d) => Math.max(0, d.value)), 1);
  const totalVal = parsed.data.reduce((sum, d) => sum + Math.max(0, d.value), 0) || 1;

  return (
    <div className="my-4 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)]/70 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--text-primary)]">
          {parsed.title || 'Embedded Chart'}
        </span>
        <span className="text-[10px] font-mono uppercase tracking-wider text-[var(--text-muted)]">
          {parsed.type}
        </span>
      </div>

      {parsed.type === 'bar' && (
        <div className="space-y-2">
          {parsed.data.map((pt, idx) => {
            const pct = Math.max(2, Math.round((Math.max(0, pt.value) / maxVal) * 100));
            return (
              <div key={`${pt.label}-${idx}`} className="flex items-center gap-3 text-xs">
                <span className="w-20 sm:w-24 truncate text-[var(--text-secondary)] font-medium">
                  {pt.label}
                </span>
                <div className="flex-1 h-5 rounded-full bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden p-0.5">
                  <div
                    className="h-full rounded-full transition-all duration-300"
                    style={{
                      width: `${pct}%`,
                      backgroundColor: PALETTE[idx % PALETTE.length],
                    }}
                  />
                </div>
                <span className="w-10 text-right font-mono text-[11px] text-[var(--text-primary)] tabular-nums">
                  {pt.value}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {parsed.type === 'line' && (() => {
        const w = 420;
        const h = 150;
        const padX = 28;
        const padY = 18;
        const step = parsed.data.length > 1 ? (w - padX * 2) / (parsed.data.length - 1) : 0;
        const coords = parsed.data.map((pt, idx) => {
          const x = parsed.data.length > 1 ? padX + idx * step : w / 2;
          const y = h - padY - (Math.max(0, pt.value) / maxVal) * (h - padY * 2);
          return { ...pt, x, y };
        });
        const polyline = coords.map((c) => `${c.x},${c.y}`).join(' ');
        const areaPath =
          coords.length > 1
            ? `M ${coords[0].x},${h - padY} L ${coords.map((c) => `${c.x},${c.y}`).join(' L ')} L ${coords[coords.length - 1].x},${h - padY} Z`
            : '';

        return (
          <svg viewBox={`0 0 ${w} ${h + 22}`} className="w-full h-auto max-h-[210px]">
            {[0, 0.5, 1].map((t) => {
              const y = h - padY - t * (h - padY * 2);
              return (
                <line
                  key={t}
                  x1={padX}
                  x2={w - padX}
                  y1={y}
                  y2={y}
                  stroke="var(--border-hairline)"
                  strokeDasharray="4 4"
                />
              );
            })}
            {areaPath && (
              <path d={areaPath} fill="rgba(183, 244, 82, 0.22)" />
            )}
            <polyline
              fill="none"
              stroke="var(--text-primary)"
              strokeWidth={2.2}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polyline}
            />
            {coords.map((c, idx) => (
              <g key={idx}>
                <circle
                  cx={c.x}
                  cy={c.y}
                  r={4.2}
                  fill="#B7F452"
                  stroke="var(--text-primary)"
                  strokeWidth={1.6}
                />
                <text
                  x={c.x}
                  y={h + 10}
                  textAnchor="middle"
                  fill="var(--text-muted)"
                  fontSize={10}
                  fontFamily="JetBrains Mono, monospace"
                >
                  {c.label}
                </text>
              </g>
            ))}
          </svg>
        );
      })()}

      {parsed.type === 'pie' && (() => {
        const size = 132;
        const stroke = 22;
        const r = (size - stroke) / 2;
        const c = 2 * Math.PI * r;
        let offset = 0;

        return (
          <div className="flex flex-wrap items-center gap-6 py-1">
            <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0">
              {parsed.data.map((pt, idx) => {
                const len = (Math.max(0, pt.value) / totalVal) * c;
                const dashOffset = -offset;
                offset += len;
                return (
                  <circle
                    key={idx}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    stroke={PALETTE[idx % PALETTE.length]}
                    strokeWidth={stroke}
                    strokeDasharray={`${Math.max(0.5, len - 2)} ${c}`}
                    strokeDashoffset={dashOffset}
                  />
                );
              })}
            </svg>
            <div className="space-y-1.5 flex-1 min-w-[140px]">
              {parsed.data.map((pt, idx) => {
                const pct = Math.round((Math.max(0, pt.value) / totalVal) * 100);
                return (
                  <div key={idx} className="flex items-center justify-between gap-2 text-xs">
                    <span className="inline-flex items-center gap-2 text-[var(--text-secondary)] truncate">
                      <span
                        className="h-2.5 w-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: PALETTE[idx % PALETTE.length] }}
                      />
                      {pt.label}
                    </span>
                    <span className="font-mono text-[11px] text-[var(--text-primary)] tabular-nums">
                      {pt.value} ({pct}%)
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}
    </div>
  );
}
