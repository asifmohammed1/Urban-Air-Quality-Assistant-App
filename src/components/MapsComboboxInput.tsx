import { useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { MapPin, Search } from 'lucide-react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions.ts';
import type { GeoCoordinates } from '../shared/airQualityModel.ts';

export const SEARCH_ERROR_ID = 'location-search-error';
const LISTBOX_ID = 'location-suggestions-listbox';

interface SearchInputFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange'
> {
  query: string;
  isLoading: boolean;
  hasError: boolean;
  onQueryChange: (val: string) => void;
}

export function SearchInputField({
  query,
  isLoading,
  hasError,
  onQueryChange,
  ...inputProps
}: SearchInputFieldProps) {
  return (
    <div className="relative flex items-center">
      <Search
        className="pointer-events-none absolute left-3 h-4 w-4 text-slate-400"
        aria-hidden="true"
      />
      <input
        id="location-search-input"
        type="text"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder="Search city (e.g. Hyderabad)..."
        autoComplete="off"
        aria-invalid={hasError}
        aria-describedby={hasError ? SEARCH_ERROR_ID : undefined}
        className="w-full rounded-lg border border-slate-300 bg-slate-50 py-2.5 pl-9 pr-20 text-sm text-slate-900 placeholder:text-slate-500 focus:border-teal-700 focus:bg-white focus:outline-none min-h-10"
        {...inputProps}
      />
      <button
        type="submit"
        disabled={isLoading || query.trim().length < 2}
        className="absolute right-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap"
      >
        Check
      </button>
    </div>
  );
}

interface MapsComboboxInputProps {
  query: string;
  isLoading: boolean;
  hasError: boolean;
  onQueryChange: (val: string) => void;
  onSelectSuggestion: (coords: GeoCoordinates, label: string) => void;
  onError: (msg: string) => void;
}

export function MapsComboboxInput({
  query,
  isLoading,
  hasError,
  onQueryChange,
  onSelectSuggestion,
  onError,
}: MapsComboboxInputProps) {
  const placesLib = useMapsLibrary('places');
  const { suggestions, resetSession } = useAutocompleteSuggestions(query);
  const [activeIndex, setActiveIndex] = useState(-1);

  const isOpen = suggestions.length > 0;
  const activeOptionId =
    isOpen && activeIndex >= 0 && activeIndex < suggestions.length
      ? `${LISTBOX_ID}-opt-${activeIndex}`
      : undefined;

  const pickSuggestion = async (suggestion: google.maps.places.AutocompleteSuggestion) => {
    if (!placesLib || !suggestion.placePrediction) return;
    try {
      const place = suggestion.placePrediction.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      if (place.location) {
        const label =
          place.formattedAddress || place.displayName || suggestion.placePrediction.text.text;
        onSelectSuggestion({ lat: place.location.lat(), lng: place.location.lng() }, label);
      }
      setActiveIndex(-1);
      resetSession();
    } catch {
      onError('Could not resolve that place. Try another neighborhood or city.');
    }
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (!isOpen) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && activeIndex >= 0 && suggestions[activeIndex]) {
      e.preventDefault();
      void pickSuggestion(suggestions[activeIndex]);
    } else if (e.key === 'Escape') {
      setActiveIndex(-1);
      resetSession();
    }
  };

  return (
    <>
      <SearchInputField
        query={query}
        isLoading={isLoading}
        hasError={hasError}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={isOpen}
        aria-controls={LISTBOX_ID}
        aria-activedescendant={activeOptionId}
        onQueryChange={(val) => {
          setActiveIndex(-1);
          onQueryChange(val);
        }}
        onKeyDown={handleKeyDown}
      />

      {isOpen && (
        <ul
          id={LISTBOX_ID}
          role="listbox"
          aria-label="Address suggestions"
          className="absolute left-0 right-0 top-full z-30 mt-1 max-h-64 overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg"
        >
          {suggestions.map((s, idx) => (
            <li
              key={s.placePrediction?.placeId ?? s.placePrediction?.text.text ?? idx}
              id={`${LISTBOX_ID}-opt-${idx}`}
              role="option"
              aria-selected={idx === activeIndex}
            >
              <button
                type="button"
                onClick={() => void pickSuggestion(s)}
                className={`flex w-full items-start gap-2.5 px-3 py-2 text-left text-sm text-slate-800 cursor-pointer ${
                  idx === activeIndex ? 'bg-teal-50 text-teal-950' : 'hover:bg-slate-100'
                }`}
              >
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
                <span className="truncate">{s.placePrediction?.text.text}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
