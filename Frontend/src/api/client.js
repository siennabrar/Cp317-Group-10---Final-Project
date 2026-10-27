// The ONLY file that talks to the backend.
// - If VITE_API_URL is set (see .env.example), requests go to the Node API.
// - Otherwise an in-browser mock of the car_rental database is used (kept in
//   localStorage, so a staff status change shows up in customer search).

import { seedVehicles, seedAvailability, seedRentals } from './mockData.js';
import {
  searchVehicles, canTransition, currentStatus, applyStatusChange, toISODate,
} from '../lib/availability.js';

const API_URL = import.meta.env.VITE_API_URL;
export const usingMock = !API_URL;

/* ---------------- Real backend ---------------- */

async function http(path, options = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body;
}

/* ---------------- Mock backend ---------------- */

const STORE_KEY = 'car-rental-mock-db-v2';
const DEFAULT_END = '2026-12-31'; // last date in the sample availability rows

function loadDb() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* storage unavailable: fall through to seed */ }
  return {
    vehicle: structuredClone(seedVehicles),
    vehicle_availability: structuredClone(seedAvailability),
    rental: structuredClone(seedRentals),
  };
}

function saveDb(db) {
  try { localStorage.setItem(STORE_KEY, JSON.stringify(db)); } catch { /* ignore */ }
}

const delay = (ms = 200) => new Promise((r) => setTimeout(r, ms));
const today = () => toISODate(new Date());

function withStatus(db, v) {
  const { status, note } = currentStatus(v.license_plate, db.vehicle_availability, today());
  return { ...v, current_status: status, status_note: note };
}

const mock = {
  async searchAvailable(params) {
    await delay();
    const db = loadDb();
    return searchVehicles(db.vehicle, db.vehicle_availability, db.rental, params);
  },
  async listVehicles() {
    await delay();
    const db = loadDb();
    return db.vehicle.map((v) => withStatus(db, v));
  },
  async updateStatus(plate, status, note) {
    await delay();
    const db = loadDb();
    const v = db.vehicle.find((x) => x.license_plate === plate);
    if (!v) throw new Error('Vehicle not found');
    const from = currentStatus(plate, db.vehicle_availability, today()).status;
    if (!canTransition(from, status)) throw new Error(`Cannot change a ${from} vehicle to ${status}`);
    const nextId = Math.max(0, ...db.vehicle_availability.map((a) => a.availability_id)) + 1;
    db.vehicle_availability = applyStatusChange(
      db.vehicle_availability, plate, status, note, today(), DEFAULT_END, nextId
    );
    saveDb(db);
    return withStatus(db, v);
  },
  async setReady(plate, ready) {
    await delay();
    const db = loadDb();
    const v = db.vehicle.find((x) => x.license_plate === plate);
    if (!v) throw new Error('Vehicle not found');
    v.ready_to_rent = ready;
    saveDb(db);
    return withStatus(db, v);
  },
  async statusLog() {
    await delay(100);
    const db = loadDb();
    return db.vehicle_availability
      .slice()
      .sort((a, b) => b.availability_id - a.availability_id)
      .slice(0, 10);
  },
  resetDemoData() {
    try { localStorage.removeItem(STORE_KEY); } catch { /* ignore */ }
  },
};

/* ---------------- Public API used by the pages ---------------- */

export const api = usingMock
  ? mock
  : {
      // GET /vehicles/available?start=YYYY-MM-DD&end=YYYY-MM-DD&type=SUV&maxPrice=100
      searchAvailable: ({ start, end, type, maxPrice }) => {
        const q = new URLSearchParams({ start, end });
        if (type && type !== 'All') q.set('type', type);
        if (maxPrice) q.set('maxPrice', maxPrice);
        return http(`/vehicles/available?${q}`);
      },
      // GET /vehicles   (each row includes current_status + status_note)
      listVehicles: () => http('/vehicles'),
      // PATCH /vehicles/:plate/status   { status, note }
      updateStatus: (plate, status, note) =>
        http(`/vehicles/${encodeURIComponent(plate)}/status`, {
          method: 'PATCH', body: JSON.stringify({ status, note }),
        }),
      // PATCH /vehicles/:plate/ready   { ready_to_rent }
      setReady: (plate, ready) =>
        http(`/vehicles/${encodeURIComponent(plate)}/ready`, {
          method: 'PATCH', body: JSON.stringify({ ready_to_rent: ready }),
        }),
      // GET /availability/recent
      statusLog: () => http('/availability/recent'),
      resetDemoData: () => {},
    };
