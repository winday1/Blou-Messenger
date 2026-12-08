import { Check, Search, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export type BirthSubPageMode = 'day' | 'month' | 'year';

export const MONTHS_FR = [
  { value: 1, label: 'Janvier' },
  { value: 2, label: 'Février' },
  { value: 3, label: 'Mars' },
  { value: 4, label: 'Avril' },
  { value: 5, label: 'Mai' },
  { value: 6, label: 'Juin' },
  { value: 7, label: 'Juillet' },
  { value: 8, label: 'Août' },
  { value: 9, label: 'Septembre' },
  { value: 10, label: 'Octobre' },
  { value: 11, label: 'Novembre' },
  { value: 12, label: 'Décembre' },
];

interface BirthDatePickerSubPageProps {
  mode: BirthSubPageMode;
  selectedDay: string;
  selectedMonth: string;
  selectedYear: string;
  onSelectDay: (day: string) => void;
  onSelectMonth: (month: string) => void;
  onSelectYear: (year: string) => void;
  onClose: () => void;
}

export function BirthDatePickerSubPage({
  mode,
  selectedDay,
  selectedMonth,
  selectedYear,
  onSelectDay,
  onSelectMonth,
  onSelectYear,
  onClose,
}: BirthDatePickerSubPageProps) {
  const [yearQuery, setYearQuery] = useState('');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose]);

  const maxDaysInMonth = useMemo(() => {
    const m = Number(selectedMonth);
    if (!m) return 31;
    const y = Number(selectedYear) || 2000; // Leap year fallback when year not picked yet
    return new Date(Date.UTC(y, m, 0)).getUTCDate();
  }, [selectedMonth, selectedYear]);

  const days = useMemo(
    () => Array.from({ length: maxDaysInMonth }, (_, i) => String(i + 1)),
    [maxDaysInMonth]
  );

  const years = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const list: string[] = [];
    for (let y = currentYear; y >= 1920; y -= 1) {
      list.push(String(y));
    }
    const q = yearQuery.trim();
    if (!q) return list;
    return list.filter((y) => y.includes(q));
  }, [yearQuery]);

  const monthObj = MONTHS_FR.find((m) => String(m.value) === selectedMonth);

  const title =
    mode === 'day'
      ? 'Sélectionne le jour'
      : mode === 'month'
      ? 'Sélectionne le mois'
      : 'Sélectionne l’année';

  const subtitle =
    mode === 'day'
      ? monthObj
        ? `${monthObj.label}${selectedYear ? ` ${selectedYear}` : ''}`
        : 'Jour de naissance'
      : mode === 'month'
      ? 'Mois de naissance'
      : 'Âge minimum requis : 13 ans';

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#080808] text-[#080808] dark:text-white">
      {/* Sub-page Header (uses Close icon X — no Back/Précédent arrow) */}
      <div className="shrink-0 border-b border-[#EAEAEA] dark:border-[#242424] bg-white dark:bg-[#080808]">
        <div className="max-w-md mx-auto px-5 py-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold tracking-tight truncate">{title}</h2>
            <p className="text-xs text-[#8A8A8A] truncate mt-0.5">{subtitle}</p>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Fermer"
            className="min-w-[44px] min-h-[44px] -mr-2 flex items-center justify-center rounded-xl hover:bg-[#F5F5F5] dark:hover:bg-[#141414] transition-colors shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {mode === 'year' && (
          <div className="max-w-md mx-auto px-5 pb-3.5">
            <div className="relative">
              <Search className="w-4 h-4 text-[#8A8A8A] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                ref={searchInputRef}
                type="text"
                inputMode="numeric"
                value={yearQuery}
                onChange={(e) => setYearQuery(e.target.value.replace(/\D/g, '').slice(0, 4))}
                placeholder="Rechercher une année (ex. 1998)..."
                className="w-full min-h-[44px] pl-10 pr-9 py-2 text-sm font-mono-tabular rounded-xl bg-[#F5F5F5] dark:bg-[#141414] border border-[#EAEAEA] dark:border-[#242424] outline-none focus:border-[#080808] dark:focus:border-white"
              />
              {yearQuery && (
                <button
                  type="button"
                  onClick={() => {
                    setYearQuery('');
                    searchInputRef.current?.focus();
                  }}
                  aria-label="Effacer"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8A8A8A]"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Scrollable Picker Grid */}
      <div className="flex-1 overflow-y-auto px-5 py-5">
        <div className="max-w-md mx-auto">
          {mode === 'day' && (
            <div className="grid grid-cols-5 sm:grid-cols-7 gap-2.5">
              {days.map((d) => {
                const active = d === selectedDay;
                return (
                  <button
                    key={d}
                    type="button"
                    onClick={() => onSelectDay(d)}
                    className={`min-h-[50px] rounded-xl font-mono-tabular text-base font-semibold border transition-all flex items-center justify-center ${
                      active
                        ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] border-transparent'
                        : 'bg-[#F5F5F5] dark:bg-[#141414] border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white'
                    }`}
                  >
                    {d.padStart(2, '0')}
                  </button>
                );
              })}
            </div>
          )}

          {mode === 'month' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {MONTHS_FR.map((m) => {
                const active = String(m.value) === selectedMonth;
                return (
                  <button
                    key={m.value}
                    type="button"
                    onClick={() => onSelectMonth(String(m.value))}
                    className={`min-h-[54px] px-4 py-3 rounded-xl border flex items-center justify-between text-left transition-all ${
                      active
                        ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] border-transparent'
                        : 'bg-[#F5F5F5] dark:bg-[#141414] border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <span
                        className={`text-xs font-mono-tabular ${
                          active ? 'opacity-80' : 'text-[#8A8A8A]'
                        }`}
                      >
                        {String(m.value).padStart(2, '0')}
                      </span>
                      <span className="text-sm font-semibold">{m.label}</span>
                    </span>
                    {active && <Check className="w-4 h-4 shrink-0" />}
                  </button>
                );
              })}
            </div>
          )}

          {mode === 'year' && (
            years.length === 0 ? (
              <p className="py-12 text-center text-sm text-[#8A8A8A]">
                Aucune année ne correspond à ta recherche.
              </p>
            ) : (
              <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5">
                {years.map((y) => {
                  const active = y === selectedYear;
                  return (
                    <button
                      key={y}
                      type="button"
                      onClick={() => onSelectYear(y)}
                      className={`min-h-[50px] rounded-xl font-mono-tabular text-base font-semibold border transition-all flex items-center justify-center ${
                        active
                          ? 'bg-[#080808] dark:bg-white text-white dark:text-[#080808] border-transparent'
                          : 'bg-[#F5F5F5] dark:bg-[#141414] border-[#EAEAEA] dark:border-[#242424] hover:border-[#080808] dark:hover:border-white'
                      }`}
                    >
                      {y}
                    </button>
                  );
                })}
              </div>
            )
          )}
        </div>
      </div>
    </div>
  );
}
