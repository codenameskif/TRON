import React, { useEffect, useRef, useState } from 'react';

interface NumericInputProps {
  value: number;
  min?: number;
  max?: number;
  fallback?: number;
  allowDecimal?: boolean;
  clearZeroOnFocus?: boolean;
  placeholder?: string;
  className?: string;
  ariaLabel?: string;
  onCommit: (next: number) => void;
}

function roundCleanDecimal(n: number): number {
  return Math.round(n * 1000) / 1000;
}

export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  min = 0,
  max = Number.MAX_SAFE_INTEGER,
  fallback,
  allowDecimal = false,
  clearZeroOnFocus = true,
  placeholder = '0',
  className = '',
  ariaLabel,
  onCommit,
}) => {
  const [focused, setFocused] = useState(false);
  const [draft, setDraft] = useState<string>(() => String(value));
  const skipNextMouseUpRef = useRef(false);

  useEffect(() => {
    if (!focused) {
      setDraft(String(value));
    }
  }, [value, focused]);

  const parseValue = (raw: string): number | null => {
    const normalized = raw.replace(',', '.').trim();
    if (!normalized || normalized === '.') return null;
    const n = allowDecimal ? parseFloat(normalized) : parseInt(normalized, 10);
    return Number.isFinite(n) ? n : null;
  };

  const clampValue = (num: number): number => {
    const clamped = Math.min(max, Math.max(min, num));
    return allowDecimal ? roundCleanDecimal(clamped) : Math.round(clamped);
  };

  const clampAndCommit = (raw: string) => {
    const parsed = parseValue(raw);
    if (parsed === null) {
      // If user left the field empty, restore previous valid value instead of overwriting it
      const safeCurrent = clampValue(Number.isFinite(value) ? value : (fallback ?? min));
      setDraft(String(safeCurrent));
      if (safeCurrent !== value) onCommit(safeCurrent);
      return;
    }
    const clamped = clampValue(parsed);
    onCommit(clamped);
    setDraft(String(clamped));
  };

  return (
    <input
      type="text"
      inputMode={allowDecimal ? 'decimal' : 'numeric'}
      aria-label={ariaLabel}
      placeholder={placeholder}
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        if (clearZeroOnFocus && parseValue(draft) === 0) {
          setDraft('');
          skipNextMouseUpRef.current = false;
        } else {
          const el = e.currentTarget;
          skipNextMouseUpRef.current = true;
          requestAnimationFrame(() => el.select());
        }
      }}
      onMouseUp={(e) => {
        // Prevent pointer release after tap/click from collapsing full-text selection
        if (skipNextMouseUpRef.current) {
          e.preventDefault();
          skipNextMouseUpRef.current = false;
        }
      }}
      onChange={(e) => {
        const raw = e.target.value;
        const pattern = allowDecimal ? /^\d*([.,]\d*)?$/ : /^\d*$/;
        if (!pattern.test(raw)) return;

        let cleaned = allowDecimal ? raw.replace(',', '.') : raw;
        if (!allowDecimal && cleaned.length > 1 && cleaned.startsWith('0')) {
          cleaned = cleaned.replace(/^0+/, '') || '0';
        } else if (allowDecimal && /^0+\d/.test(cleaned)) {
          cleaned = cleaned.replace(/^0+(\d)/, '$1');
        }
        setDraft(cleaned);

        const parsed = parseValue(cleaned);
        if (parsed !== null && parsed >= min && parsed <= max) {
          onCommit(allowDecimal ? roundCleanDecimal(parsed) : parsed);
        }
      }}
      onBlur={() => {
        setFocused(false);
        skipNextMouseUpRef.current = false;
        clampAndCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          clampAndCommit(draft);
          e.currentTarget.blur();
        } else if (e.key === 'Escape') {
          setDraft(String(value));
          e.currentTarget.blur();
        }
      }}
      className={className}
    />
  );
};
