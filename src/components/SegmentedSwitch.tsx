import React from 'react';

export interface SegmentedOption<T extends string | number> {
  value: T;
  label: React.ReactNode;
  sub?: React.ReactNode;
  title?: string;
}

interface SegmentedSwitchProps<T extends string | number> {
  value: T;
  options: readonly SegmentedOption<T>[];
  onChange: (value: T) => void;
  ariaLabel?: string;
  fullWidth?: boolean;
  size?: 'sm' | 'md';
  disabled?: boolean;
  className?: string;
}

export function SegmentedSwitch<T extends string | number>({
  value,
  options,
  onChange,
  ariaLabel,
  fullWidth = false,
  size = 'md',
  disabled = false,
  className = '',
}: SegmentedSwitchProps<T>) {
  const activeIdx = Math.max(
    0,
    options.findIndex((o) => o.value === value)
  );
  const count = Math.max(1, options.length);
  const hasActive = options.some((o) => o.value === value);

  const heightCls = size === 'sm' ? 'min-h-[34px] py-1 px-2.5 text-xs' : 'min-h-[40px] py-1.5 px-3 text-xs sm:text-sm';

  return (
    <div
      role="radiogroup"
      aria-label={ariaLabel}
      className={`${
        fullWidth ? 'flex w-full' : 'inline-flex'
      } p-1 rounded-full bg-[var(--seg-track)] border border-[var(--seg-border)] select-none ${
        disabled ? 'opacity-60 pointer-events-none' : ''
      } ${className}`}
    >
      <div className={`relative grid grid-flow-col auto-cols-fr items-stretch ${fullWidth ? 'w-full' : ''}`}>
        {hasActive && (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 rounded-full bg-[var(--seg-thumb)] border border-[var(--seg-border)] shadow-sm transition-transform duration-200 ease-out pointer-events-none"
            style={{
              width: `${100 / count}%`,
              transform: `translateX(${activeIdx * 100}%)`,
            }}
          />
        )}
        {options.map((opt) => {
          const active = opt.value === value;
          return (
            <button
              key={String(opt.value)}
              type="button"
              role="radio"
              aria-checked={active}
              title={opt.title}
              disabled={disabled}
              onClick={() => onChange(opt.value)}
              className={`relative z-10 flex flex-col items-center justify-center text-center rounded-full transition-colors whitespace-nowrap min-w-0 ${heightCls} ${
                active ? 'text-[var(--text)] font-semibold' : 'text-[var(--muted)] hover:text-[var(--text)] font-medium'
              }`}
            >
              <span className="truncate max-w-full leading-tight">{opt.label}</span>
              {opt.sub !== undefined && (
                <span
                  className={`text-[0.65rem] leading-none mt-0.5 tabular-nums ${
                    active ? 'text-[var(--text)]/75' : 'text-[var(--muted)]/80'
                  }`}
                >
                  {opt.sub}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
