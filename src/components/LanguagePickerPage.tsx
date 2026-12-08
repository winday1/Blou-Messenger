import { ArrowLeft, Check, Globe, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { LANGUAGE_LABELS } from '../i18n/translations';
import type { LanguageCode } from '../types/blou';

interface LanguagePickerPageProps {
  selectedLanguage: LanguageCode;
  onSelect: (code: LanguageCode) => void | Promise<void>;
  onBack: () => void;
  saving?: boolean;
}

const LANGUAGE_META: Record<LanguageCode, { region: string; englishName: string }> = {
  fr: { region: 'Francophonie · International', englishName: 'French' },
  en: { region: 'Global · International', englishName: 'English' },
  es: { region: 'España · Latinoamérica', englishName: 'Spanish' },
  pt: { region: 'Brasil · Portugal · PALOP', englishName: 'Portuguese' },
  sw: { region: 'Afrika Mashariki na Kati · RDC', englishName: 'Swahili' },
};

export function LanguagePickerPage({
  selectedLanguage,
  onSelect,
  onBack,
  saving = false,
}: LanguagePickerPageProps) {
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

  const filteredLanguages = useMemo(() => {
    const codes = Object.keys(LANGUAGE_LABELS) as LanguageCode[];
    const q = query.toLowerCase().trim();
    if (!q) return codes;
    return codes.filter((code) => {
      const label = LANGUAGE_LABELS[code].toLowerCase();
      const meta = LANGUAGE_META[code];
      return (
        label.includes(q) ||
        code.toLowerCase().includes(q) ||
        meta.englishName.toLowerCase().includes(q) ||
        meta.region.toLowerCase().includes(q)
      );
    });
  }, [query]);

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
              <h1 className="text-base font-semibold tracking-tight truncate">{t.profile.language}</h1>
              <p className="text-xs text-[#8A8A8A] truncate">{t.profile.languageSubtitle}</p>
            </div>
          </div>

          <span className="text-xs font-mono-tabular text-[#8A8A8A] shrink-0 uppercase">
            {selectedLanguage}
          </span>
        </div>

        <div className="max-w-3xl mx-auto px-4 pb-3">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.profile.searchLanguage}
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
      </div>

      {/* Independently Scrollable Language List */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 py-2 divide-y divide-[#EAEAEA] dark:divide-[#1C1C1C]">
          {filteredLanguages.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#8A8A8A]">
              {t.profile.noLanguageFound}
            </div>
          ) : (
            filteredLanguages.map((code) => {
              const isSelected = code === selectedLanguage;
              const meta = LANGUAGE_META[code];
              return (
                <button
                  key={code}
                  type="button"
                  disabled={saving}
                  onClick={() => onSelect(code)}
                  className={`w-full min-h-[58px] px-3 py-3 flex items-center justify-between gap-3 text-left transition-colors rounded-lg my-0.5 ${
                    isSelected
                      ? 'bg-[#F5F5F5] dark:bg-[#141414]'
                      : 'hover:bg-[#F5F5F5]/70 dark:hover:bg-[#121212]'
                  } disabled:opacity-60`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg border border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#0E0E0E] flex items-center justify-center shrink-0">
                      <Globe className="w-4 h-4 text-[#8A8A8A]" />
                    </div>
                    <div className="min-w-0">
                      <p className={`text-sm truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {LANGUAGE_LABELS[code]}
                      </p>
                      <p className="text-xs text-[#8A8A8A] truncate">{meta.region}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono-tabular uppercase text-[#8A8A8A]">
                      {code}
                    </span>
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
