// UI-1 Vehicle Availability + UI-2 Filter by Vehicle Type
import { useEffect, useState } from 'react';
import { api } from '../api/client.js';
import VehicleCard from '../components/VehicleCard.jsx';
import {
  MAX_RENTAL_DAYS,
  VEHICLE_TYPES,
  rentalDays,
  toISODate,
  validateDateRange,
} from '../lib/availability.js';

const addDays = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return toISODate(d);
};

export default function BrowseVehicles() {
  const [form, setForm] = useState({ start: addDays(1), end: addDays(4), type: 'All', maxPrice: '' });
  const [query, setQuery] = useState(form); // the search that was actually run
  const [results, setResults] = useState([]);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const runSearch = async (params) => {
    const msg = validateDateRange(params.start, params.end);
    if (msg) {
      setError(msg);
      setResults([]);
      return;
    }
    setError(null);
    setLoading(true);
    try {
      setResults(await api.searchAvailable(params));
      setQuery(params);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  // Search once on load, and re-run when the type filter changes (UI-2 feels instant).
  useEffect(() => { runSearch(form); /* eslint-disable-next-line */ }, [form.type]);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));
  const days = rentalDays(query.start, query.end);

  return (
    <section>
      <header className="page-head">
        <h1>Find a car</h1>
        <p className="muted">Pick your dates to see every vehicle free for the whole trip.</p>
      </header>

      <form
        className="search panel"
        onSubmit={(e) => { e.preventDefault(); runSearch(form); }}
        aria-label="Search available vehicles"
      >
        <label>
          Pickup date
          <input type="date" value={form.start} min={toISODate(new Date())} onChange={update('start')} required />
        </label>
        <label>
          Return date
          <input type="date" value={form.end} min={form.start} onChange={update('end')} required />
        </label>
        <label>
          Max price / day
          <input type="number" min="0" step="5" placeholder="Any" value={form.maxPrice} onChange={update('maxPrice')} />
        </label>
        <button className="btn btn--primary" type="submit" disabled={loading}>
          {loading ? 'Searching…' : 'Search'}
        </button>
      </form>

      <div className="type-filter" role="group" aria-label="Filter by vehicle type">
        {['All', ...VEHICLE_TYPES].map((t) => (
          <button
            key={t}
            type="button"
            className={`pill ${form.type === t ? 'pill--on' : ''}`}
            aria-pressed={form.type === t}
            onClick={() => setForm((f) => ({ ...f, type: t }))}
          >
            {t}
          </button>
        ))}
      </div>

      {error && <div className="alert" role="alert">{error}</div>}

      {!error && (
        <p className="result-count">
          {loading ? 'Checking availability…' : (
            <>
              <strong>{results.length}</strong> vehicle{results.length === 1 ? '' : 's'} available
              {' '}for {days} day{days === 1 ? '' : 's'} · max rental {MAX_RENTAL_DAYS} days
            </>
          )}
        </p>
      )}

      {!error && !loading && results.length === 0 && (
        <div className="empty panel">
          No vehicles match those dates and filters. Try different dates or another vehicle type.
        </div>
      )}

      <div className="grid">
        {results.map((v) => <VehicleCard key={v.license_plate} vehicle={v} days={days} />)}
      </div>
    </section>
  );
}
