'use client';

import React, { useState, useEffect, useRef } from 'react';

export function formatIsoToDMY(iso?: string | null): string {
  if (!iso) return '';
  const m = String(iso).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return String(iso);
  return `${m[3]}/${m[2]}/${m[1]}`;
}

export function parseDMYToIso(dmy: string): string | null {
  const m = String(dmy || '').trim().match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31 || yyyy < 1900 || yyyy > 2100) {
    return null;
  }
  const dt = new Date(yyyy, mm - 1, dd);
  if (
    dt.getFullYear() !== yyyy ||
    dt.getMonth() !== mm - 1 ||
    dt.getDate() !== dd
  ) {
    return null;
  }
  return `${String(yyyy).padStart(4, '0')}-${String(mm).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
}

interface DateInputDMYProps {
  id?: string;
  value: string; // YYYY-MM-DD atau ''
  onChange: (isoDate: string) => void;
  disabled?: boolean;
  placeholder?: string;
  ariaLabel?: string;
  title?: string;
  className?: string;
  inputClassName?: string;
  allowEmpty?: boolean;
}

export default function DateInputDMY({
  id,
  value,
  onChange,
  disabled = false,
  placeholder = 'dd/mm/yyyy',
  ariaLabel,
  title,
  className = '',
  inputClassName = '',
  allowEmpty = true,
}: DateInputDMYProps) {
  const [text, setText] = useState<string>(() => formatIsoToDMY(value));
  const nativePickerRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setText(formatIsoToDMY(value));
  }, [value]);

  const handleTextChange = (raw: string) => {
    // Hanya izinkan digit & slash; bantu format otomatis dd/mm/yyyy saat mengetik
    const digits = raw.replace(/\D/g, '').slice(0, 8);
    let formatted = digits;
    if (digits.length > 4) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
    } else if (digits.length > 2) {
      formatted = `${digits.slice(0, 2)}/${digits.slice(2)}`;
    }
    setText(formatted);

    if (digits.length === 0 && allowEmpty) {
      onChange('');
      return;
    }
    if (digits.length === 8) {
      const iso = parseDMYToIso(formatted);
      if (iso) {
        onChange(iso);
      }
    }
  };

  const handleBlur = () => {
    if (!text.trim()) {
      if (allowEmpty) onChange('');
      else setText(formatIsoToDMY(value));
      return;
    }
    const iso = parseDMYToIso(text);
    if (iso) {
      onChange(iso);
      setText(formatIsoToDMY(iso));
    } else {
      // Kembalikan ke nilai valid sebelumnya bila input tidak lengkap/salah
      setText(formatIsoToDMY(value));
    }
  };

  const handleOpenPicker = () => {
    if (disabled || !nativePickerRef.current) return;
    const el = nativePickerRef.current;
    if (typeof (el as any).showPicker === 'function') {
      try {
        (el as any).showPicker();
        return;
      } catch {
        // fallback ke focus/click
      }
    }
    el.focus();
    el.click();
  };

  return (
    <div
      className={`relative inline-flex items-center gap-1 ${className}`}
      title={title}
    >
      <input
        id={id}
        type="text"
        inputMode="numeric"
        maxLength={10}
        disabled={disabled}
        value={text}
        onChange={(e) => handleTextChange(e.target.value)}
        onBlur={handleBlur}
        placeholder={placeholder}
        aria-label={ariaLabel}
        className={`w-[84px] bg-transparent font-mono text-xs font-bold tracking-tight tabular-nums focus:outline-none disabled:opacity-50 ${inputClassName}`}
      />
      <button
        type="button"
        disabled={disabled}
        aria-label="Pilih tanggal kalender"
        onClick={handleOpenPicker}
        className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-[#525252] transition hover:bg-black/5 hover:text-[#111827] disabled:cursor-not-allowed disabled:opacity-40"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className="h-3.5 w-3.5"
        >
          <rect x="3" y="4" width="18" height="18" rx="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
        </svg>
      </button>
      <input
        ref={nativePickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        disabled={disabled}
        value={value || ''}
        onChange={(e) => {
          onChange(e.target.value);
          setText(formatIsoToDMY(e.target.value));
        }}
        className="pointer-events-none absolute right-0 bottom-0 h-0 w-0 opacity-0"
      />
    </div>
  );
}
