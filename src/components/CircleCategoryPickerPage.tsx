import {
  ArrowLeft,
  BookOpen,
  Briefcase,
  Building2,
  Check,
  Cpu,
  HeartPulse,
  Layers,
  Palette,
  Search,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import type { CircleCategory } from '../types/blou';

interface CircleCategoryPickerPageProps {
  selectedCategory: CircleCategory;
  onSelect: (category: CircleCategory) => void;
  onBack: () => void;
}

const CIRCLE_CATEGORIES_ORDER: CircleCategory[] = [
  'community',
  'technology',
  'entrepreneurship',
  'education',
  'culture',
  'business',
  'wellness',
  'general',
];

const CATEGORY_ICONS: Record<CircleCategory, React.ComponentType<{ className?: string }>> = {
  community: Users,
  technology: Cpu,
  entrepreneurship: Briefcase,
  education: BookOpen,
  culture: Palette,
  business: Building2,
  wellness: HeartPulse,
  general: Layers,
};

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CircleCategoryPickerPage({
  selectedCategory,
  onSelect,
  onBack,
}: CircleCategoryPickerPageProps) {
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

  const filteredCategories = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return CIRCLE_CATEGORIES_ORDER;
    return CIRCLE_CATEGORIES_ORDER.filter((cat) => {
      const label = normalizeSearch(t.circles.categories[cat]);
      const desc = normalizeSearch(t.circles.categoryDescs[cat]);
      return label.includes(q) || desc.includes(q) || cat.includes(q);
    });
  }, [query, t]);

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
              <h1 className="text-base font-semibold tracking-tight truncate">{t.circles.category}</h1>
              <p className="text-xs text-[#8A8A8A] truncate">{t.circles.categorySubtitle}</p>
            </div>
          </div>

          <span className="text-xs font-mono-tabular text-[#8A8A8A] shrink-0">
            {filteredCategories.length}
          </span>
        </div>

        {/* Search & Current Selection Bar */}
        <div className="max-w-3xl mx-auto px-4 pb-3 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.circles.searchCategory}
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

          <div className="flex items-center justify-between text-xs text-[#8A8A8A] px-1">
            <span>{t.circles.categories[selectedCategory]}</span>
            <span className="font-mono-tabular uppercase">{selectedCategory}</span>
          </div>
        </div>
      </div>

      {/* Independently Scrollable Category List */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 py-2 divide-y divide-[#EAEAEA] dark:divide-[#1C1C1C]">
          {filteredCategories.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#8A8A8A]">
              {t.circles.noCategoryFound}
            </div>
          ) : (
            filteredCategories.map((cat) => {
              const Icon = CATEGORY_ICONS[cat];
              const isSelected = cat === selectedCategory;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => onSelect(cat)}
                  className={`w-full min-h-[60px] px-3 py-3 flex items-center justify-between gap-3 text-left transition-colors rounded-lg my-0.5 ${
                    isSelected
                      ? 'bg-[#F5F5F5] dark:bg-[#141414]'
                      : 'hover:bg-[#F5F5F5]/70 dark:hover:bg-[#121212]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0E0E0E] flex items-center justify-center shrink-0">
                      <Icon className="w-4 h-4 text-[#080808] dark:text-white" />
                    </div>
                    <div className="min-w-0">
                      <p className={`text-sm truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {t.circles.categories[cat]}
                      </p>
                      <p className="text-xs text-[#8A8A8A] truncate">
                        {t.circles.categoryDescs[cat]}
                      </p>
                    </div>
                  </div>

                  <span className="w-5 h-5 flex items-center justify-center shrink-0">
                    {isSelected && <Check className="w-4 h-4 text-[#080808] dark:text-white" />}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
