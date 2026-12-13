import { Calendar, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  MONTHS,
  detectDateInText,
  formatPdfDateChoice,
  type DateFormatStyle,
} from '../pdf/dateUtils';

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

interface DatePickerDropdownProps {
  currentText: string;
  onApplyDate: (formattedDate: string, replacedMatched?: string) => void;
}

export function DatePickerDropdown({ currentText, onApplyDate }: DatePickerDropdownProps) {
  const detected = detectDateInText(currentText);
  const [open, setOpen] = useState(false);
  const [selectedDate, setSelectedDate] = useState<Date>(() => detected?.date ?? new Date());
  const [viewYear, setViewYear] = useState<number>(() => (detected?.date ?? new Date()).getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(() => (detected?.date ?? new Date()).getMonth());
  const [formatStyle, setFormatStyle] = useState<DateFormatStyle>(
    () => detected?.style ?? 'ordinal',
  );

  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const [today] = useState<Date>(() => new Date());
  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();

  const shiftMonth = (delta: number) => {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  };

  const handleSelectDay = (day: number) => {
    const picked = new Date(viewYear, viewMonth, day);
    setSelectedDate(picked);
    const formatted = formatPdfDateChoice(picked, formatStyle);
    onApplyDate(formatted, detected?.matched);
    setOpen(false);
  };

  const yearOptions: number[] = [];
  for (let y = 1990; y <= 2040; y++) yearOptions.push(y);

  return (
    <div ref={containerRef} style={{ position: 'relative' }}>
      <button
        type="button"
        className="tb-btn secondary"
        style={{
          width: '100%',
          justifyContent: 'space-between',
          height: 36,
          padding: '0 10px',
        }}
        onClick={() => setOpen((v) => !v)}
      >
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Calendar size={14} />
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              fontSize: 12.5,
            }}
          >
            {detected ? `Date: ${detected.matched}` : 'Pick / insert date'}
          </span>
        </span>
        <ChevronDown size={14} />
      </button>

      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            right: 0,
            zIndex: 50,
            background: 'var(--bg-chrome)',
            border: '1px solid var(--hairline-strong)',
            borderRadius: 'var(--radius-md)',
            boxShadow: 'var(--shadow-float)',
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          {/* Month / Year Header */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button
              type="button"
              className="icon-mini-btn"
              onClick={() => shiftMonth(-1)}
              aria-label="Previous month"
            >
              <ChevronLeft size={14} />
            </button>

            <select
              className="zoom-select"
              style={{ flex: 1, minWidth: 0 }}
              value={viewMonth}
              onChange={(e) => setViewMonth(Number(e.target.value))}
              aria-label="Month"
            >
              {MONTHS.map((m, idx) => (
                <option key={m} value={idx}>
                  {m}
                </option>
              ))}
            </select>

            <select
              className="zoom-select"
              style={{ width: 68 }}
              value={viewYear}
              onChange={(e) => setViewYear(Number(e.target.value))}
              aria-label="Year"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>

            <button
              type="button"
              className="icon-mini-btn"
              onClick={() => shiftMonth(1)}
              aria-label="Next month"
            >
              <ChevronRight size={14} />
            </button>
          </div>

          {/* Weekday Headers */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              textAlign: 'center',
              fontSize: 11,
              color: 'var(--text-muted)',
              fontWeight: 500,
            }}
          >
            {WEEKDAYS.map((w) => (
              <span key={w}>{w}</span>
            ))}
          </div>

          {/* Days Grid */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(7, 1fr)',
              gap: 2,
            }}
          >
            {Array.from({ length: firstDayOfMonth }).map((_, idx) => (
              <span key={`empty-${idx}`} />
            ))}
            {Array.from({ length: daysInMonth }, (_, idx) => {
              const day = idx + 1;
              const isSelected =
                selectedDate.getFullYear() === viewYear &&
                selectedDate.getMonth() === viewMonth &&
                selectedDate.getDate() === day;
              const isToday =
                today.getFullYear() === viewYear &&
                today.getMonth() === viewMonth &&
                today.getDate() === day;
              return (
                <button
                  key={day}
                  type="button"
                  onClick={() => handleSelectDay(day)}
                  style={{
                    height: 30,
                    border: isToday && !isSelected ? '1px solid var(--accent)' : 'none',
                    borderRadius: 'var(--radius-xs)',
                    background: isSelected ? 'var(--accent)' : 'transparent',
                    color: isSelected ? '#ffffff' : 'var(--text-primary)',
                    fontSize: 12,
                    fontWeight: isSelected ? 600 : 400,
                    cursor: 'pointer',
                  }}
                >
                  {day}
                </button>
              );
            })}
          </div>

          {/* Date Format Selector */}
          <div className="field-group" style={{ paddingTop: 4, borderTop: '1px solid var(--hairline)' }}>
            <label className="field-label" style={{ fontSize: 11 }}>
              Format
            </label>
            <select
              className="field-select"
              style={{ padding: '4px 8px', minHeight: 32, fontSize: 12 }}
              value={formatStyle}
              onChange={(e) => setFormatStyle(e.target.value as DateFormatStyle)}
            >
              <option value="ordinal">{formatPdfDateChoice(selectedDate, 'ordinal')}</option>
              <option value="long">{formatPdfDateChoice(selectedDate, 'long')}</option>
              <option value="dmy">{formatPdfDateChoice(selectedDate, 'dmy')}</option>
              <option value="iso">{formatPdfDateChoice(selectedDate, 'iso')}</option>
            </select>
          </div>
        </div>
      )}
    </div>
  );
}
