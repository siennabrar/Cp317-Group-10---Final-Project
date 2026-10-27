// Run with: npm test
// Each block maps to a Sprint 1 acceptance criterion (Confirmation column).
// Data comes from the team's car_rental.sql sample rows.
import { describe, it, expect } from 'vitest';
import {
  MAX_RENTAL_DAYS, STATUS, validateDateRange, rentalDays, rangesOverlap,
  isVehicleAvailable, searchVehicles, canTransition, currentStatus, applyStatusChange,
} from './availability.js';
import { seedVehicles, seedAvailability, seedRentals } from '../api/mockData.js';

const TODAY = new Date(2026, 9, 27); // Oct 27 2026
const V = Object.fromEntries(seedVehicles.map((v) => [v.license_plate, v]));
const avail = (v, s, e) => isVehicleAvailable(v, seedAvailability, seedRentals, s, e);

describe('UI-1 date validation', () => {
  it('accepts a normal 3-day rental', () => {
    expect(validateDateRange('2026-10-28', '2026-10-31', TODAY)).toBeNull();
    expect(rentalDays('2026-10-28', '2026-10-31')).toBe(3);
  });
  it('day count matches the sample total_cost (Corolla 5 days x $55 = $275)', () => {
    expect(rentalDays('2026-10-20', '2026-10-25') * V.ABCD123.daily_rate).toBe(275);
  });
  it('rejects a pickup in the past', () => {
    expect(validateDateRange('2026-10-20', '2026-10-25', TODAY)).toMatch(/past/);
  });
  it('rejects return on or before pickup', () => {
    expect(validateDateRange('2026-10-28', '2026-10-28', TODAY)).toMatch(/after/);
  });
  it(`enforces the ${MAX_RENTAL_DAYS}-day max rental period`, () => {
    expect(validateDateRange('2026-11-01', '2026-12-01', TODAY)).toBeNull();
    expect(validateDateRange('2026-11-01', '2026-12-02', TODAY)).toMatch(/at most/);
  });
});

describe('UI-1 availability for a set time (sample DB data)', () => {
  it('uses inclusive date overlap like SQL BETWEEN', () => {
    expect(rangesOverlap('2026-10-25', '2026-10-27', '2026-10-20', '2026-10-25')).toBe(true);
    expect(rangesOverlap('2026-10-26', '2026-10-27', '2026-10-20', '2026-10-25')).toBe(false);
  });
  it('Corolla is free from Oct 26 but not while its Rented row covers the dates', () => {
    expect(avail(V.ABCD123, '2026-10-28', '2026-10-31')).toBe(true);
    expect(avail(V.ABCD123, '2026-10-24', '2026-10-28')).toBe(false);
  });
  it('a car with no Available row covering the whole trip is hidden (past Dec 31)', () => {
    expect(avail(V.MNOP012, '2026-12-20', '2027-01-05')).toBe(false);
  });
  it('a Reserved or Active rental blocks the dates; Cancelled does not', () => {
    const extra = { license_plate: 'MNOP012', pickup_date: '2026-11-10', return_date: '2026-11-12' };
    const check = (status) => isVehicleAvailable(V.MNOP012, seedAvailability,
      [{ ...extra, rental_status: status }], '2026-11-11', '2026-11-14');
    expect(check('Reserved')).toBe(false);
    expect(check('Active')).toBe(false);
    expect(check('Cancelled')).toBe(true);
  });
});

describe('REP-2 cars not ready / in maintenance do not appear in search', () => {
  it('Mustang (Maintenance + ready_to_rent = FALSE) is hidden', () => {
    expect(avail(V.IJKL789, '2026-11-05', '2026-11-08')).toBe(false);
  });
  it('a car with ready_to_rent = FALSE is hidden even if its dates are free', () => {
    expect(avail({ ...V.ABCD123, ready_to_rent: false }, '2026-10-28', '2026-10-31')).toBe(false);
  });
  it('flagging a car today removes it from search', () => {
    const today = '2026-10-27';
    const rows = applyStatusChange(seedAvailability, 'EFGH456', STATUS.MAINTENANCE, 'Brakes', today, '2026-12-31', 99);
    expect(currentStatus('EFGH456', rows, today).status).toBe(STATUS.MAINTENANCE);
    expect(isVehicleAvailable(V.EFGH456, rows, seedRentals, '2026-10-28', '2026-10-30')).toBe(false);
    // old Available row is cut off at yesterday, history kept
    expect(rows.find((r) => r.availability_id === 4).end_date).toBe('2026-10-26');
  });
});

describe('UI-2 filter by type and price', () => {
  const run = (p) => searchVehicles(seedVehicles, seedAvailability, seedRentals,
    { start: '2026-11-01', end: '2026-11-04', ...p }).map((v) => v.license_plate);
  it('All returns every rentable car, cheapest first', () => {
    expect(run({ type: 'All' })).toEqual(['ABCD123', 'EFGH456', 'MNOP012']);
  });
  it('type filter returns only that type', () => {
    expect(run({ type: 'SUV' })).toEqual(['EFGH456']);
  });
  it('max price filter', () => {
    expect(run({ maxPrice: 100 })).toEqual(['ABCD123', 'EFGH456']);
  });
});

describe('REP-2 status transitions', () => {
  it('allows check-out, check-in, flag, repair and releasing a hold', () => {
    expect(canTransition(STATUS.AVAILABLE, STATUS.RENTED)).toBe(true);
    expect(canTransition(STATUS.RENTED, STATUS.AVAILABLE)).toBe(true);
    expect(canTransition(STATUS.AVAILABLE, STATUS.MAINTENANCE)).toBe(true);
    expect(canTransition(STATUS.MAINTENANCE, STATUS.AVAILABLE)).toBe(true);
    expect(canTransition(STATUS.ON_HOLD, STATUS.AVAILABLE)).toBe(true);
  });
  it('blocks renting out a car in maintenance', () => {
    expect(canTransition(STATUS.MAINTENANCE, STATUS.RENTED)).toBe(false);
  });
});
