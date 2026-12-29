interface BrandMarkProps {
  size?: number;
}

export function BrandMark({ size = 24 }: BrandMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <circle cx="14" cy="14" r="4.2" fill="var(--text-primary)" />
      <circle cx="21.5" cy="7.5" r="2.7" fill="var(--text-primary)" />
      <circle cx="22.5" cy="19.5" r="2.2" fill="var(--text-primary)" />
      <circle cx="6.2" cy="17.8" r="2.6" fill="var(--text-primary)" />
      <path
        d="M16.8 11.4L19.6 9M17.4 16L20.5 18.2M10.4 15.5L8.4 16.6"
        stroke="var(--text-primary)"
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <circle cx="14" cy="14" r="1.5" fill="var(--lime)" />
    </svg>
  );
}

interface ProjectGlyphProps {
  name: string;
  accentColor: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
}

export function ProjectGlyph({ name, accentColor, size = 'md' }: ProjectGlyphProps) {
  const letters =
    name
      .trim()
      .split(/[\s-_]+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() || '')
      .join('') || 'P';

  const dims =
    size === 'xs'
      ? 'w-6 h-6 text-[9.5px]'
      : size === 'sm'
        ? 'w-8 h-8 text-[11px]'
        : size === 'lg'
          ? 'w-12 h-12 text-sm'
          : 'w-11 h-11 text-xs';

  return (
    <div
      className={`${dims} rounded-full shrink-0 flex items-center justify-center font-display font-semibold tracking-tight select-none border border-[var(--border-hairline)]`}
      style={{
        backgroundColor: `${accentColor}1E`,
        color: 'var(--text-primary)',
      }}
      aria-hidden="true"
    >
      {letters}
    </div>
  );
}
