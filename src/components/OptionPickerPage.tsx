import { ArrowLeft, Check, Search, X } from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';

export interface PickerOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  meta?: string;
  icon?: React.ComponentType<{ className?: string }>;
  swatchHex?: string;
}

interface OptionPickerPageProps<T extends string = string> {
  title: string;
  subtitle?: string;
  options: Array<PickerOption<T>>;
  selectedValue: T;
  onSelect: (value: T) => void | Promise<void>;
  onBack: () => void;
  saving?: boolean;
  searchable?: boolean;
  searchPlaceholder?: string;
  emptyText?: string;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function OptionPickerPage<T extends string = string>({
  title,
  subtitle,
  options,
  selectedValue,
  onSelect,
  onBack,
  saving = false,
  searchable = false,
  searchPlaceholder = 'Rechercher...',
  emptyText = 'Aucun élément trouvé.',
}: OptionPickerPageProps<T>) {
  const { t } = useBlou();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onBack]);

  const showSearch = searchable || options.length > 5;

  const filteredOptions = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return options;
    return options.filter((opt) => {
      return (
        normalizeSearch(opt.label).includes(q) ||
        normalizeSearch(opt.description || '').includes(q) ||
        normalizeSearch(opt.meta || '').includes(q) ||
        opt.value.toLowerCase().includes(q)
      );
    });
  }, [options, query]);

  const currentOption = options.find((o) => o.value === selectedValue);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-white dark:bg-[#080808] text-[#080808] dark:text-white">
      {/* Sub-page Fixed Header */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808]">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label={t.common.cancel}
              className="min-w-[44px] min-h-[44px] -ml-2 flex items-center justify-center rounded-lg hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight truncate">{title}</h1>
              {subtitle && <p className="text-xs text-[#8A8A8A] truncate">{subtitle}</p>}
            </div>
          </div>

          {currentOption && (
            <span className="text-xs text-[#8A8A8A] truncate max-w-[160px] shrink-0">
              {currentOption.label}
            </span>
          )}
        </div>

        {showSearch && (
          <div className="max-w-3xl mx-auto px-4 pb-3">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={searchPlaceholder}
                className="w-full min-h-[44px] pl-10 pr-10 py-2.5 text-sm rounded-lg bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    inputRef.current?.focus();
                  }}
                  aria-label={t.common.close}
                  className="min-w-[36px] min-h-[36px] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 text-[#8A8A8A] hover:text-[#080808] dark:hover:text-white rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Independently Scrollable Options List */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 py-2 divide-y divide-[#EAEAEA] dark:divide-[#1C1C1C]">
          {filteredOptions.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#8A8A8A]">{emptyText}</div>
          ) : (
            filteredOptions.map((opt) => {
              const Icon = opt.icon;
              const isSelected = opt.value === selectedValue;
              return (
                <button
                  key={opt.value}
                  type="button"
                  disabled={saving}
                  onClick={() => onSelect(opt.value)}
                  className={`w-full min-h-[58px] px-3 py-3 flex items-center justify-between gap-3 text-left transition-colors rounded-lg my-0.5 ${
                    isSelected
                      ? 'bg-[#F5F5F5] dark:bg-[#141414]'
                      : 'hover:bg-[#F5F5F5]/70 dark:hover:bg-[#121212]'
                  } disabled:opacity-60`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {opt.swatchHex ? (
                      <span
                        className="w-9 h-9 rounded-full border border-[#EAEAEA] dark:border-[#242424] shrink-0 flex items-center justify-center"
                        style={{ backgroundColor: opt.swatchHex }}
                      >
                        {isSelected && <Check className="w-4 h-4 text-white" />}
                      </span>
                    ) : Icon ? (
                      <div className="w-9 h-9 rounded-lg border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0E0E0E] flex items-center justify-center shrink-0">
                        <Icon className="w-4 h-4 text-[#080808] dark:text-white" />
                      </div>
                    ) : null}

                    <div className="min-w-0">
                      <p className={`text-sm truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {opt.label}
                      </p>
                      {opt.description && (
                        <p className="text-xs text-[#8A8A8A] truncate mt-0.5">{opt.description}</p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    {opt.meta && (
                      <span className="text-xs font-mono-tabular text-[#8A8A8A]">{opt.meta}</span>
                    )}
                    <span className="w-5 h-5 flex items-center justify-center">
                      {isSelected && <Check className="w-4 h-4 text-[#080808] dark:text-white" />}
                    </span>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
