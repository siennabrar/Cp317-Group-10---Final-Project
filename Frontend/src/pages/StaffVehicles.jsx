// REP-2 Vehicle Status Management (staff only)
import { useEffect, useMemo, useState } from 'react';
import { api } from '../api/client.js';
import StatusBadge from '../components/StatusBadge.jsx';
import { STATUS, allowedTransitions } from '../lib/availability.js';

const STATUS_TABS = [STATUS.AVAILABLE, STATUS.ON_HOLD, STATUS.RENTED, STATUS.MAINTENANCE];

export default function StaffVehicles() {
  const [vehicles, setVehicles] = useState([]);
  const [log, setLog] = useState([]);
  const [filter, setFilter] = useState('All');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(null);
  const [pending, setPending] = useState(null); // { vehicle, to, label } awaiting a maintenance note
  const [note, setNote] = useState('');
  const [toast, setToast] = useState(null);

  const refresh = async () => {
    const [v, l] = await Promise.all([api.listVehicles(), api.statusLog()]);
    setVehicles(v);
    setLog(l);
  };

  useEffect(() => { refresh(); }, []);

  const counts = useMemo(() => {
    const c = { All: vehicles.length };
    STATUS_TABS.forEach((s) => { c[s] = vehicles.filter((v) => v.current_status === s).length; });
    c.notReady = vehicles.filter((v) => !v.ready_to_rent).length;
    return c;
  }, [vehicles]);

  const shown = vehicles.filter((v) => {
    if (filter === 'notReady' ? v.ready_to_rent : filter !== 'All' && v.current_status !== filter) return false;
    const q = search.trim().toLowerCase();
    return !q || `${v.make} ${v.model} ${v.license_plate} ${v.vehicle_type}`.toLowerCase().includes(q);
  });

  const flash = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3000);
  };

  const run = async (vehicle, fn, msg) => {
    setBusy(vehicle.license_plate);
    try {
      await fn();
      flash(msg);
      await refresh();
    } catch (e) {
      flash(`Error: ${e.message}`);
    } finally {
      setBusy(null);
    }
  };

  const label = (v) => `${v.make} ${v.model} (${v.license_plate})`;

  const changeStatus = (v, to, noteText = '') =>
    run(v, () => api.updateStatus(v.license_plate, to, noteText), `${label(v)} → ${to}`);

  const toggleReady = (v) =>
    run(v, () => api.setReady(v.license_plate, !v.ready_to_rent),
      `${label(v)} marked ${v.ready_to_rent ? 'not ready' : 'ready to rent'}`);

  const onAction = (v, t) => {
    if (t.to === STATUS.MAINTENANCE) {
      setPending({ vehicle: v, ...t });
      setNote('');
    } else {
      changeStatus(v, t.to);
    }
  };

  const nameOf = (plate) => {
    const v = vehicles.find((x) => x.license_plate === plate);
    return v ? label(v) : plate;
  };

  const tabs = [
    ['All', 'All vehicles'],
    ...STATUS_TABS.map((s) => [s, s]),
    ['notReady', 'Not ready'],
  ];

  return (
    <section>
      <header className="page-head">
        <h1>Fleet status</h1>
        <p className="muted">
          Check cars in and out, and flag them for maintenance. Only cars that are Available and ready to rent appear in customer search.
        </p>
      </header>

      <div className="stats">
        {tabs.map(([key, text]) => (
          <button
            key={key}
            className={`stat ${filter === key ? 'stat--on' : ''}`}
            onClick={() => setFilter(key)}
            aria-pressed={filter === key}
          >
            <span className="stat__num">{counts[key] ?? 0}</span>
            <span className="stat__label">{text}</span>
          </button>
        ))}
      </div>

      <div className="panel">
        <input
          className="table-search"
          type="search"
          placeholder="Search make, model, plate or type"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Vehicle</th>
                <th>Plate</th>
                <th>Type</th>
                <th>Status today</th>
                <th>Ready to rent</th>
                <th aria-label="Actions" />
              </tr>
            </thead>
            <tbody>
              {shown.map((v) => (
                <tr key={v.license_plate}>
                  <td>
                    <strong>{v.make} {v.model}</strong> <span className="muted">{v.year}</span>
                    {v.current_status === STATUS.MAINTENANCE && v.status_note && (
                      <div className="note">⚠ {v.status_note}</div>
                    )}
                  </td>
                  <td className="mono">{v.license_plate}</td>
                  <td>{v.vehicle_type}</td>
                  <td><StatusBadge status={v.current_status} /></td>
                  <td>
                    <button
                      className={`toggle ${v.ready_to_rent ? 'toggle--on' : ''}`}
                      role="switch"
                      aria-checked={!!v.ready_to_rent}
                      disabled={busy === v.license_plate}
                      onClick={() => toggleReady(v)}
                      title="Cleaned, inspected and fuelled"
                    >
                      {v.ready_to_rent ? 'Ready' : 'Not ready'}
                    </button>
                  </td>
                  <td className="actions"><div className="actions__inner">
                    {allowedTransitions(v.current_status).map((t) => (
                      <button
                        key={t.label}
                        className={`btn btn--sm ${t.to === STATUS.MAINTENANCE ? 'btn--warn' : ''}`}
                        disabled={busy === v.license_plate}
                        onClick={() => onAction(v, t)}
                      >
                        {t.label}
                      </button>
                    ))}
                  </div></td>
                </tr>
              ))}
              {shown.length === 0 && (
                <tr><td colSpan={6} className="muted center">No vehicles match.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="panel">
        <h2>Recent availability entries</h2>
        <ul className="log">
          {log.map((e) => (
            <li key={e.availability_id}>
              {nameOf(e.license_plate)}: <StatusBadge status={e.status} />{' '}
              <span className="muted">{e.start_date} → {e.end_date}</span>
              {e.note ? ` (“${e.note}”)` : ''}
            </li>
          ))}
        </ul>
      </div>

      {pending && (
        <div className="modal-back" onClick={() => setPending(null)}>
          <form
            className="modal panel"
            onClick={(e) => e.stopPropagation()}
            onSubmit={(e) => {
              e.preventDefault();
              changeStatus(pending.vehicle, pending.to, note.trim());
              setPending(null);
            }}
          >
            <h2>Flag for maintenance</h2>
            <p className="muted">
              {label(pending.vehicle)} will be hidden from customer search until it is marked repaired.
            </p>
            <label>
              What needs attention?
              <textarea
                autoFocus
                required
                rows={3}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="e.g. Front-left tire low, check engine light on"
              />
            </label>
            <div className="modal__actions">
              <button type="button" className="btn" onClick={() => setPending(null)}>Cancel</button>
              <button type="submit" className="btn btn--warn">Flag vehicle</button>
            </div>
          </form>
        </div>
      )}

      {toast && <div className="toast" role="status">{toast}</div>}
    </section>
  );
}
