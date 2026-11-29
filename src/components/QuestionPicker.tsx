import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';

export interface QuestionPickerOption {
  id: string;
  title: string;
  typeLabel: string;
}

export function QuestionPicker({
  label,
  placeholder,
  value,
  options,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  options: QuestionPickerOption[];
  onChange: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(-1);
  const wrapRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const labelId = useId();
  const listId = useId();
  const selected = options.find((o) => o.id === value);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => `${o.title} ${o.typeLabel}`.toLowerCase().includes(q));
  }, [options, query]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      setActive(-1);
      return;
    }
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const raf = requestAnimationFrame(() => searchRef.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const selectedIndex = filtered.findIndex((o) => o.id === value);
    setActive(selectedIndex >= 0 ? selectedIndex : 0);
  }, [open, query]);

  useEffect(() => {
    if (!open || active < 0) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const choose = (id: string) => {
    onChange(id);
    setOpen(false);
    requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const openMenu = () => {
    setOpen(true);
    setQuery('');
  };

  const onTriggerKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      openMenu();
    }
  };

  const onSearchKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const option = filtered[active];
      if (option) choose(option.id);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      triggerRef.current?.focus();
    }
  };

  return (
    <div className="qpick-field">
      <span className="qpick-label" id={labelId}>
        {label}
      </span>
      <div className="qpick" ref={wrapRef}>
        <button
          type="button"
          ref={triggerRef}
          className="qpick-trigger"
          aria-label={`${label}：${selected?.title ?? placeholder}`}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => (open ? setOpen(false) : openMenu())}
          onKeyDown={onTriggerKeyDown}
        >
          <span className={selected ? 'qpick-value' : 'qpick-placeholder'}>{selected?.title ?? placeholder}</span>
          {selected && <span className="qpick-badge">{selected.typeLabel}</span>}
          <svg className="qpick-chev" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path d="m3.5 6 4.5 4.5L12.5 6" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>

        {open && (
          <div className="qpick-menu">
            <div className="qpick-search">
              <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="7" cy="7" r="4.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="m10.5 10.5 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
              </svg>
              <input
                ref={searchRef}
                type="search"
                value={query}
                placeholder="搜索题目"
                aria-label="搜索题目"
                aria-controls={listId}
                aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onSearchKeyDown}
              />
            </div>
            {value && (
              <button type="button" className="qpick-clear" onClick={() => choose('')}>
                <span aria-hidden="true">×</span>
                清除选择
              </button>
            )}
            {filtered.length > 0 ? (
              <ul className="qpick-list" id={listId} role="listbox" aria-labelledby={labelId}>
                {filtered.map((option, i) => (
                  <li key={option.id} role="presentation">
                    <button
                      type="button"
                      id={`${listId}-${i}`}
                      role="option"
                      aria-selected={option.id === value}
                      className={`qpick-option${i === active ? ' active' : ''}${option.id === value ? ' selected' : ''}`}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => choose(option.id)}
                    >
                      <span className="qpick-option-title">{option.title}</span>
                      <span className="qpick-badge">{option.typeLabel}</span>
                      <span className="qpick-check" aria-hidden="true">
                        {option.id === value ? '✓' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="qpick-empty">没有匹配的题目</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
