import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  describeWeatherCode,
  fetchCurrentWeather,
  geocodeCity,
  getWeatherLocation,
  setWeatherLocation,
  type CurrentWeather,
  type WeatherLocation,
} from './weatherApi';
const WEATHER_FONT = 'var(--font-family)';

const ENTER_DURATION_S = 0.2;

interface LocationSetupProps {
  onSet: (location: WeatherLocation) => void;
  onCancel?: () => void;
}

function LocationSetup({ onSet, onCancel }: LocationSetupProps) {
  const [query, setQuery] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isDisabled = isLoading || !query.trim();

  async function submit() {
    const city = query.trim();
    if (!city || isLoading) return;
    setIsLoading(true);
    setError(null);
    try {
      const location = await geocodeCity(city);
      if (!location) {
        setError('city not found');
        return;
      }
      setWeatherLocation(location);
      onSet(location);
    } catch {
      setError('lookup failed');
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5" style={{ fontFamily: WEATHER_FONT }}>
      <div className="text-fg-muted" style={{ fontSize: 'var(--font-size-sm)' }}>
        set weather location
      </div>
      <div className="flex items-center gap-2">
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
            if (event.key === 'Escape') onCancel?.();
          }}
          placeholder="city name"
          className="rounded-row border border-border-subtle bg-transparent px-2 py-1 text-fg-prominent outline-none focus:border-border"
          style={{ fontSize: 'var(--font-size-sm)', width: 140 }}
        />
        <button
          type="button"
          onClick={() => void submit()}
          disabled={isDisabled}
          className={isDisabled ? 'text-fg-faint' : 'text-fg-prominent'}
          style={{ fontSize: 'var(--font-size-sm)', cursor: isDisabled ? 'default' : 'pointer' }}
        >
          set
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-fg-faint" style={{ fontSize: 'var(--font-size-sm)' }}>
            cancel
          </button>
        )}
      </div>
      {error && (
        <div className="text-accent-link-broken" style={{ fontSize: 'var(--font-size-sm)' }}>
          {error}
        </div>
      )}
    </div>
  );
}

/** Home header's weather: one quiet line — temperature, condition, city.
 *  Click the city to change it; with no city set it offers the setup inline. */
export function WeatherChip() {
  const [location, setLocation] = useState<WeatherLocation | null>(getWeatherLocation);
  const [weather, setWeather] = useState<CurrentWeather | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (!location) return;
    let cancelled = false;
    setStatus('loading');
    fetchCurrentWeather(location)
      .then((result) => {
        if (cancelled) return;
        setWeather(result);
        setStatus(result ? 'ready' : 'error');
      })
      .catch(() => {
        if (!cancelled) setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [location]);

  if (isEditing) {
    return (
      <LocationSetup
        onSet={(next) => {
          setLocation(next);
          setIsEditing(false);
        }}
        onCancel={() => setIsEditing(false)}
      />
    );
  }

  if (!location) {
    return (
      <button type="button" onClick={() => setIsEditing(true)} className="text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent">
        [set weather]
      </button>
    );
  }

  return (
    <motion.span
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: ENTER_DURATION_S, ease: 'easeOut' }}
      className="flex items-baseline gap-2"
    >
      {status === 'ready' && weather ? (
        <>
          <span className="text-fg-prominent">{Math.round(weather.tempC)}°</span>
          <span className="text-fg-muted">{describeWeatherCode(weather.code).toLowerCase()}</span>
        </>
      ) : (
        <span className={status === 'error' ? 'text-accent-link-broken' : 'text-fg-faint'}>{status === 'error' ? 'weather offline' : '…'}</span>
      )}
      <button
        type="button"
        onClick={() => setIsEditing(true)}
        title="click to change location"
        className="text-fg-faint transition-colors duration-panel ease-panel hover:text-fg-prominent"
      >
        {location.name}
      </button>
    </motion.span>
  );
}
