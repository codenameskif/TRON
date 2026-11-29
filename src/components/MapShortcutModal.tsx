import React, { useEffect, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  Briefcase,
  Check,
  Crosshair,
  Droplets,
  Fuel,
  Home,
  MapPin,
  Navigation,
  Search,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { MapShortcut, MapShortcutIcon } from '../types/launcher';
import { searchOsmPlaces, type OsmPlaceResult } from '../utils/osmService';

export const SHORTCUT_ICON_OPTIONS: Array<{
  id: MapShortcutIcon;
  label: string;
  color: string;
}> = [
  { id: 'home', label: 'Домой', color: '#2e7bff' },
  { id: 'work', label: 'Работа', color: '#8b5cf6' },
  { id: 'wash', label: 'Мойка', color: '#22b8e8' },
  { id: 'fuel', label: 'Заправка', color: '#f5b82e' },
  { id: 'pin', label: 'Точка', color: '#35d66b' },
];

export function renderShortcutIcon(icon: MapShortcutIcon, className = 'w-4 h-4') {
  switch (icon) {
    case 'home':
      return <Home className={className} />;
    case 'work':
      return <Briefcase className={className} />;
    case 'wash':
      return <Droplets className={className} />;
    case 'fuel':
      return <Fuel className={className} />;
    default:
      return <MapPin className={className} />;
  }
}

export function getShortcutAccent(icon: MapShortcutIcon): string {
  return SHORTCUT_ICON_OPTIONS.find((x) => x.id === icon)?.color || '#2e7bff';
}

function isQuotaError(err: unknown): boolean {
  const msg = String((err as { message?: string; status?: string })?.message || err || '');
  const status = String((err as { status?: string })?.status || '');
  return (
    status === 'RESOURCE_EXHAUSTED' ||
    status === 'OVER_QUERY_LIMIT' ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('429')
  );
}

/** Mounted only inside <APIProvider> when Google Maps is active */
const GooglePlacesFieldSearch: React.FC<{
  activeLat: number;
  activeLon: number;
  onSelectPlace: (info: { placeName: string; address?: string; lat: number; lng: number }) => void;
}> = ({ activeLat, activeLon, onSelectPlace }) => {
  const placesLib = useMapsLibrary('places');
  const [query, setQuery] = useState('');
  const [suggestions, setSuggestions] = useState<google.maps.places.AutocompleteSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const sessionTokenRef = useRef<google.maps.places.AutocompleteSessionToken | null>(null);

  useEffect(() => {
    if (!placesLib) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setSuggestions([]);
      return;
    }
    const timer = setTimeout(async () => {
      if (!sessionTokenRef.current) {
        sessionTokenRef.current = new placesLib.AutocompleteSessionToken();
      }
      setLoading(true);
      try {
        const res = await placesLib.AutocompleteSuggestion.fetchAutocompleteSuggestions({
          input: trimmed,
          sessionToken: sessionTokenRef.current,
          locationBias: {
            center: { lat: activeLat, lng: activeLon },
            radius: 50000,
          },
        });
        setSuggestions(res.suggestions || []);
      } catch (err) {
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
        }
        setSuggestions([]);
      } finally {
        setLoading(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [placesLib, query, activeLat, activeLon]);

  const handlePick = async (s: google.maps.places.AutocompleteSuggestion) => {
    if (!s.placePrediction) return;
    try {
      const place = s.placePrediction.toPlace();
      await place.fetchFields({ fields: ['displayName', 'formattedAddress', 'location'] });
      sessionTokenRef.current = null;
      const loc = place.location;
      if (loc) {
        onSelectPlace({
          placeName: place.displayName || s.placePrediction.text.text,
          address: place.formattedAddress || undefined,
          lat: loc.lat(),
          lng: loc.lng(),
        });
        setQuery('');
        setSuggestions([]);
      }
    } catch (err) {
      if (isQuotaError(err)) {
        window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
      }
    }
  };

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[var(--panel2)] border border-[var(--bd)]">
        <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Найти адрес или место через Google Карты…"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--muted)]"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setSuggestions([]);
            }}
            aria-label="Очистить поиск"
            className="p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {loading && <div className="text-xs text-[var(--muted)] px-1">Поиск мест…</div>}

      {!loading && suggestions.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded-xl border border-[var(--bd)] bg-[var(--panel2)] divide-y divide-[var(--bd)]/50">
          {suggestions.map((s, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => handlePick(s)}
                className="w-full text-left px-3 py-2 text-xs md:text-sm hover:bg-[var(--blue)]/15 transition-colors"
              >
                {s.placePrediction?.text.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/** OSM / OpenRouteService / Nominatim place search when Google Places is off */
const OsmPlacesFieldSearch: React.FC<{
  activeLat: number;
  activeLon: number;
  orsApiKey?: string;
  onSelectPlace: (info: { placeName: string; address?: string; lat: number; lng: number }) => void;
}> = ({ activeLat, activeLon, orsApiKey, onSelectPlace }) => {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<OsmPlaceResult[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      const found = await searchOsmPlaces(trimmed, activeLat, activeLon, orsApiKey);
      if (!cancelled) {
        setResults(found);
        setLoading(false);
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, activeLat, activeLon, orsApiKey]);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[var(--panel2)] border border-[var(--bd)]">
        <Search className="w-4 h-4 text-[var(--muted)] shrink-0" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Найти адрес или место (OSM / OpenRouteService)…"
          className="flex-1 bg-transparent text-sm outline-none placeholder:text-[var(--muted)]"
        />
        {query && (
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setResults([]);
            }}
            aria-label="Очистить поиск"
            className="p-0.5 text-[var(--muted)] hover:text-[var(--text)]"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {loading && <div className="text-xs text-[var(--muted)] px-1">Поиск мест…</div>}

      {!loading && results.length > 0 && (
        <ul className="max-h-40 overflow-y-auto rounded-xl border border-[var(--bd)] bg-[var(--panel2)] divide-y divide-[var(--bd)]/50">
          {results.map((r, idx) => (
            <li key={idx}>
              <button
                type="button"
                onClick={() => {
                  onSelectPlace({
                    placeName: r.name,
                    address: r.address,
                    lat: r.lat,
                    lng: r.lng,
                  });
                  setQuery('');
                  setResults([]);
                }}
                className="w-full text-left px-3 py-2 text-xs md:text-sm hover:bg-[var(--blue)]/15 transition-colors"
              >
                <span className="block font-medium truncate">{r.name}</span>
                {r.address && <span className="block text-[0.6875rem] text-[var(--muted)] truncate">{r.address}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

interface MapShortcutModalProps {
  draft: MapShortcut;
  isNew: boolean;
  canDelete: boolean;
  googlePlacesEnabled: boolean;
  osmOrsApiKey?: string;
  activeLat: number;
  activeLon: number;
  onChangeDraft: (next: MapShortcut) => void;
  onStartPickOnMap: () => void;
  onSave: () => void;
  onDelete: () => void;
  onClose: () => void;
}

export const MapShortcutModal: React.FC<MapShortcutModalProps> = ({
  draft,
  isNew,
  canDelete,
  googlePlacesEnabled,
  osmOrsApiKey,
  activeLat,
  activeLon,
  onChangeDraft,
  onStartPickOnMap,
  onSave,
  onDelete,
  onClose,
}) => {
  const hasCoords = draft.lat != null && draft.lng != null;
  const [autoMode, setAutoMode] = useState(!hasCoords && Boolean(draft.searchQuery));

  const handleUseCurrentGps = () => {
    setAutoMode(false);
    onChangeDraft({
      ...draft,
      lat: Number(activeLat.toFixed(6)),
      lng: Number(activeLon.toFixed(6)),
      placeName: draft.placeName || 'Текущая позиция',
      address: `${activeLat.toFixed(5)}, ${activeLon.toFixed(5)}`,
    });
  };

  const handleEnableAutoNearest = () => {
    setAutoMode(true);
    const defaultQ =
      draft.searchQuery ||
      (draft.icon === 'wash' ? 'автомойка' : draft.icon === 'fuel' ? 'АЗС заправка' : draft.label);
    onChangeDraft({
      ...draft,
      lat: null,
      lng: null,
      placeName: undefined,
      address: undefined,
      searchQuery: defaultQ,
    });
  };

  const handleClearPoint = () => {
    setAutoMode(false);
    onChangeDraft({
      ...draft,
      lat: null,
      lng: null,
      placeName: undefined,
      address: undefined,
      searchQuery: undefined,
    });
  };

  return (
    <div
      className="anim-backdrop fixed inset-0 z-[75] flex items-center justify-center p-2.5 sm:p-4 bg-black/65 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Редактирование виджета карты"
      onClick={onClose}
    >
      <div
        className="anim-modal w-full max-w-lg max-h-full rounded-2xl bg-[var(--panel)] border border-[var(--bd)] shadow-2xl overflow-hidden flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-[var(--bd)] shrink-0">
          <div className="flex items-center gap-2">
            <span
              className="w-8 h-8 rounded-xl grid place-items-center text-white"
              style={{ backgroundColor: getShortcutAccent(draft.icon) }}
            >
              {renderShortcutIcon(draft.icon, 'w-4 h-4')}
            </span>
            <h3 className="text-base font-semibold">
              {isNew ? 'Новый виджет карты' : `Настройка «${draft.label || 'Точка'}»`}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Закрыть"
            className="p-1.5 rounded-lg hover:bg-[var(--panel2)] text-[var(--muted)]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-3.5 sm:p-4 space-y-3 overflow-y-auto no-scrollbar">
          {/* Name + Icon */}
          <div className="space-y-2">
            <label className="block text-xs text-[var(--muted)] font-medium">Название кнопки</label>
            <input
              value={draft.label}
              maxLength={18}
              onChange={(e) => onChangeDraft({ ...draft, label: e.target.value })}
              placeholder="Например: Домой, Офис, Мойка 24ч"
              className="w-full px-3 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-sm outline-none focus:border-[var(--blue)]"
            />

            <div className="flex flex-wrap gap-1.5 pt-1">
              {SHORTCUT_ICON_OPTIONS.map((opt) => {
                const active = draft.icon === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChangeDraft({ ...draft, icon: opt.id })}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-colors ${
                      active
                        ? 'border-[var(--blue)] bg-[var(--panel)] ring-1 ring-[var(--blue)] text-[var(--text)]'
                        : 'border-[var(--bd)] bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span style={{ color: opt.color }}>{renderShortcutIcon(opt.id, 'w-3.5 h-3.5')}</span>
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Destination selection */}
          <div className="space-y-2.5 pt-2 border-t border-[var(--bd)]">
            <div className="flex items-center justify-between">
              <span className="text-xs text-[var(--muted)] font-medium">Точка назначения</span>
              {(hasCoords || draft.searchQuery) && (
                <button
                  type="button"
                  onClick={handleClearPoint}
                  className="text-[0.6875rem] text-[#ff5a5f] hover:underline"
                >
                  Сбросить адрес
                </button>
              )}
            </div>

            {googlePlacesEnabled ? (
              <GooglePlacesFieldSearch
                activeLat={activeLat}
                activeLon={activeLon}
                onSelectPlace={(info) => {
                  setAutoMode(false);
                  onChangeDraft({
                    ...draft,
                    placeName: info.placeName,
                    address: info.address,
                    lat: info.lat,
                    lng: info.lng,
                  });
                }}
              />
            ) : (
              <OsmPlacesFieldSearch
                activeLat={activeLat}
                activeLon={activeLon}
                orsApiKey={osmOrsApiKey}
                onSelectPlace={(info) => {
                  setAutoMode(false);
                  onChangeDraft({
                    ...draft,
                    placeName: info.placeName,
                    address: info.address,
                    lat: info.lat,
                    lng: info.lng,
                  });
                }}
              />
            )}

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onStartPickOnMap}
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-xs font-medium hover:border-[var(--blue)] transition-colors"
              >
                <Crosshair className="w-3.5 h-3.5 text-[var(--blue)]" />
                <span>Указать на карте</span>
              </button>

              <button
                type="button"
                onClick={handleUseCurrentGps}
                className="flex items-center justify-center gap-1.5 px-3 py-2.5 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-xs font-medium hover:border-[var(--blue)] transition-colors"
              >
                <Navigation className="w-3.5 h-3.5 text-[#35d66b]" />
                <span>Я сейчас здесь</span>
              </button>
            </div>

            {googlePlacesEnabled && (
              <div className="space-y-1.5">
                <button
                  type="button"
                  onClick={handleEnableAutoNearest}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-medium transition-colors ${
                    autoMode && !hasCoords
                      ? 'border-[var(--blue)] bg-[var(--panel)] ring-1 ring-[var(--blue)] text-[var(--text)]'
                      : 'border-[var(--bd)] bg-[var(--panel2)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-[#f5b82e]" />
                    <span>Автопоиск ближайшего места по запросу</span>
                  </span>
                  {autoMode && !hasCoords && <Check className="w-3.5 h-3.5 text-[var(--blue)]" />}
                </button>

                {autoMode && !hasCoords && (
                  <input
                    value={draft.searchQuery || ''}
                    maxLength={64}
                    onChange={(e) => onChangeDraft({ ...draft, searchQuery: e.target.value })}
                    placeholder="Запрос, например: автомойка самообслуживания"
                    className="w-full px-3 py-2 rounded-xl bg-[var(--panel2)] border border-[var(--bd)] text-xs outline-none focus:border-[var(--blue)]"
                  />
                )}
              </div>
            )}

            {/* Current saved summary */}
            <div className="px-3 py-2.5 rounded-xl bg-[var(--panel2)]/70 border border-[var(--bd)]/70 text-xs">
              {hasCoords ? (
                <div className="space-y-0.5">
                  <div className="font-medium text-[var(--text)] truncate">
                    {draft.placeName || draft.label || 'Сохранённая точка'}
                  </div>
                  <div className="text-[var(--muted)] truncate">
                    {draft.address || `${draft.lat!.toFixed(5)}, ${draft.lng!.toFixed(5)}`}
                  </div>
                </div>
              ) : draft.searchQuery ? (
                <div className="text-[var(--muted)]">
                  Режим автопоиска рядом: <b className="text-[var(--text)]">«{draft.searchQuery}»</b>
                </div>
              ) : (
                <div className="text-[var(--muted)]">
                  Адрес не задан — выберите место через поиск, на карте или кнопкой «Я сейчас здесь».
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-t border-[var(--bd)] bg-[var(--panel2)]/40 shrink-0">
          {!isNew && canDelete ? (
            <button
              type="button"
              onClick={onDelete}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium text-[#ff5a5f] hover:bg-[#ff5a5f]/10 transition-colors"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Удалить</span>
            </button>
          ) : (
            <div />
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-xl bg-[var(--panel2)] text-xs font-medium hover:opacity-90"
            >
              Отмена
            </button>
            <button
              type="button"
              onClick={onSave}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--blue)] text-[var(--onb)] text-xs font-semibold hover:opacity-95"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Сохранить</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
