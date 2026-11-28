import { useEffect, useRef, useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type {
  CommuteMode,
  FiltrationLevel,
  HeatingSource,
  HouseholdProfile,
  SensitiveGroup,
} from '../shared/airQualityModel.ts';
import { FormField, SelectField } from './ui/FormField.tsx';

interface HouseholdProfileDrawerProps {
  isOpen: boolean;
  profile: HouseholdProfile;
  onClose: () => void;
  onSave: (updated: HouseholdProfile) => void;
}

const SENSITIVE_GROUP_OPTIONS: ReadonlyArray<{ id: SensitiveGroup; label: string }> = [
  { id: 'children', label: 'Infants & Children' },
  { id: 'elderly', label: 'Older Adults (65+)' },
  { id: 'respiratory', label: 'Asthma / Respiratory Sensitivity' },
  { id: 'pregnant', label: 'Pregnant Household Member' },
  { id: 'athletes', label: 'Outdoor Runners / Cyclists' },
];

const COMMUTE_OPTIONS: ReadonlyArray<{ value: CommuteMode; label: string }> = [
  { value: 'gas_car', label: 'Gasoline / Diesel Car' },
  { value: 'hybrid_ev', label: 'Hybrid / Electric Vehicle' },
  { value: 'public_transit', label: 'Public Transit (Rail / Bus)' },
  { value: 'walk_bike', label: 'Walking / Cycling' },
];

const HEATING_OPTIONS: ReadonlyArray<{ value: HeatingSource; label: string }> = [
  { value: 'wood_coal', label: 'Wood Stove / Solid Fuel' },
  { value: 'natural_gas', label: 'Natural Gas Furnace & Stove' },
  { value: 'electric_heat_pump', label: 'Electric Heat Pump & Induction' },
];

const FILTRATION_OPTIONS: ReadonlyArray<{ value: FiltrationLevel; label: string }> = [
  { value: 'none', label: 'No Active Purifier' },
  { value: 'diy_merv13', label: 'DIY Box Fan + MERV-13 Filter' },
  { value: 'hepa_purifier', label: 'True HEPA Air Purifier(s)' },
];

const FOCUSABLE_SELECTOR =
  'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

function HouseholdProfileDialog({
  profile,
  onClose,
  onSave,
}: Omit<HouseholdProfileDrawerProps, 'isOpen'>) {
  const [draft, setDraft] = useState<HouseholdProfile>(profile);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const firstInput = dialogRef.current?.querySelector<HTMLElement>('input, button');
    firstInput?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key !== 'Tab' || !dialogRef.current) return;

      const focusables = Array.from(
        dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)
      );
      if (focusables.length === 0) return;

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [onClose]);

  const toggleGroup = (group: SensitiveGroup) => {
    setDraft((prev) => ({
      ...prev,
      sensitiveGroups: prev.sensitiveGroups.includes(group)
        ? prev.sensitiveGroups.filter((g) => g !== group)
        : [...prev.sensitiveGroups, group],
    }));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave(draft);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        tabIndex={-1}
        aria-label="Close household profile panel"
        onClick={onClose}
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs cursor-default"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="profile-dialog-title"
        className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl border-l border-slate-200"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="profile-dialog-title" className="text-lg font-bold text-slate-900">
              Household Air & Mobility Profile
            </h2>
            <p className="text-xs text-slate-600">
              Tailors routines, indoor CADR math, and emission swap impact
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close household profile panel"
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900 min-h-10 min-w-10 flex items-center justify-center cursor-pointer"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <FormField
              id="household-name"
              label="Household Label"
              type="text"
              required
              maxLength={60}
              value={draft.householdName}
              onChange={(e) => setDraft({ ...draft, householdName: e.target.value })}
            />

            <FormField
              id="household-size"
              label="People in Home"
              type="number"
              min={1}
              max={20}
              required
              value={draft.householdSize}
              onChange={(e) =>
                setDraft({ ...draft, householdSize: Math.max(1, Number(e.target.value) || 1) })
              }
              className="tabular-nums"
            />
          </div>

          <fieldset>
            <legend className="text-sm font-medium text-slate-800">
              Vulnerable & Sensitive Groups
            </legend>
            <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {SENSITIVE_GROUP_OPTIONS.map((opt) => {
                const checked = draft.sensitiveGroups.includes(opt.id);
                return (
                  <label
                    key={opt.id}
                    className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm cursor-pointer transition-colors ${
                      checked
                        ? 'border-teal-700 bg-teal-50/70 text-teal-950 font-medium'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleGroup(opt.id)}
                      className="h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-700"
                    />
                    <span>{opt.label}</span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              id="commute-mode"
              label="Primary Commute Mode"
              value={draft.commuteMode}
              options={COMMUTE_OPTIONS}
              onValueChange={(commuteMode) => setDraft({ ...draft, commuteMode })}
            />

            <FormField
              id="commute-km"
              label="Daily Round-Trip (km)"
              type="number"
              min={0}
              max={300}
              required
              value={draft.dailyCommuteKm}
              onChange={(e) =>
                setDraft({ ...draft, dailyCommuteKm: Math.max(0, Number(e.target.value) || 0) })
              }
              className="tabular-nums"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              id="heating-source"
              label="Heating & Cooking Fuel"
              value={draft.heatingSource}
              options={HEATING_OPTIONS}
              onValueChange={(heatingSource) => setDraft({ ...draft, heatingSource })}
            />

            <SelectField
              id="filtration-level"
              label="Indoor Air Filtration"
              value={draft.filtrationLevel}
              options={FILTRATION_OPTIONS}
              onValueChange={(filtrationLevel) => setDraft({ ...draft, filtrationLevel })}
            />
          </div>

          <FormField
            id="home-size"
            label="Living Space Area (m²)"
            type="number"
            min={15}
            max={1500}
            required
            value={draft.homeSizeSqM}
            onChange={(e) =>
              setDraft({ ...draft, homeSizeSqM: Math.max(15, Number(e.target.value) || 80) })
            }
            className="tabular-nums"
          />

          <div className="flex items-center justify-end gap-3 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 min-h-10 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-lg bg-teal-700 px-5 py-2 text-sm font-medium text-white hover:bg-teal-800 min-h-10 cursor-pointer"
            >
              Save & Recompute Plan
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function HouseholdProfileDrawer({
  isOpen,
  profile,
  onClose,
  onSave,
}: HouseholdProfileDrawerProps) {
  if (!isOpen) return null;
  return <HouseholdProfileDialog profile={profile} onClose={onClose} onSave={onSave} />;
}
