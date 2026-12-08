import { ArrowLeft, Check, LocateFixed, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useBlou } from '../context/BlouContext';
import { COUNTRIES, detectUserCountryIso, getCountryByIso } from '../data/countries';

interface CountryPickerPageProps {
  selectedIso: string;
  onSelect: (iso: string) => void | Promise<void>;
  onBack: () => void;
  saving?: boolean;
}

function normalizeSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function CountryPickerPage({ selectedIso, onSelect, onBack, saving = false }: CountryPickerPageProps) {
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

  const currentCountry = getCountryByIso(selectedIso);

  const filteredCountries = useMemo(() => {
    const q = normalizeSearch(query);
    if (!q) return COUNTRIES;
    return COUNTRIES.filter((country) => {
      const nameNorm = normalizeSearch(country.name);
      const isoNorm = country.iso.toLowerCase();
      const dialNorm = country.dialCode.toLowerCase();
      return nameNorm.includes(q) || isoNorm.includes(q) || dialNorm.includes(q);
    });
  }, [query]);

  const handleAutoDetect = () => {
    const detectedIso = detectUserCountryIso();
    onSelect(detectedIso);
  };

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
              <h1 className="text-base font-semibold tracking-tight truncate">{t.auth.country}</h1>
              <p className="text-xs text-[#8A8A8A] truncate">{t.auth.countrySubtitle}</p>
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={handleAutoDetect}
            className="min-h-[40px] px-3 py-1.5 rounded-lg border border-[#EAEAEA] dark:border-[#242424] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[#F5F5F5] dark:hover:bg-[#141414] disabled:opacity-50 shrink-0 transition-colors"
          >
            <LocateFixed className="w-3.5 h-3.5" />
            <span>{t.auth.detectCountry}</span>
          </button>
        </div>

        {/* Search & Current Country Bar */}
        <div className="max-w-3xl mx-auto px-4 pb-3 space-y-2.5">
          <div className="relative">
            <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.auth.countrySearchPlaceholder}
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
            <span>
              {currentCountry.flag} {currentCountry.name} ({currentCountry.dialCode})
            </span>
            <span className="font-mono-tabular">{filteredCountries.length}</span>
          </div>
        </div>
      </div>

      {/* Independently Scrollable Country List */}
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto px-4 py-2 divide-y divide-[#EAEAEA] dark:divide-[#1C1C1C]">
          {filteredCountries.length === 0 ? (
            <div className="py-16 text-center text-sm text-[#8A8A8A]">
              {t.auth.noCountryFound}
            </div>
          ) : (
            filteredCountries.map((country) => {
              const isSelected = country.iso === selectedIso.toUpperCase();
              return (
                <button
                  key={country.iso}
                  type="button"
                  disabled={saving}
                  onClick={() => onSelect(country.iso)}
                  className={`w-full min-h-[54px] px-3 py-3 flex items-center justify-between gap-3 text-left transition-colors rounded-lg my-0.5 ${
                    isSelected
                      ? 'bg-[#F5F5F5] dark:bg-[#141414]'
                      : 'hover:bg-[#F5F5F5]/70 dark:hover:bg-[#121212]'
                  } disabled:opacity-60`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-xl leading-none shrink-0" aria-hidden="true">
                      {country.flag}
                    </span>
                    <div className="min-w-0">
                      <p className={`text-sm truncate ${isSelected ? 'font-semibold' : 'font-medium'}`}>
                        {country.name}
                      </p>
                      <p className="text-[11px] font-mono-tabular text-[#8A8A8A]">
                        {country.iso}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <span className="text-xs font-mono-tabular text-[#8A8A8A]">
                      {country.dialCode}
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
