const ICON = { Sedan: '🚗', SUV: '🚙', Truck: '🛻', Coupe: '🏎️' };

export default function VehicleCard({ vehicle, days }) {
  const rate = vehicle.daily_rate != null ? Number(vehicle.daily_rate) : null;
  return (
    <article className="vcard" data-testid="vehicle-card">
      <div className="vcard__art" aria-hidden="true">{ICON[vehicle.vehicle_type] || '🚗'}</div>
      <div className="vcard__body">
        <div className="vcard__top">
          <h3>{vehicle.make} {vehicle.model}</h3>
          <span className="chip">{vehicle.vehicle_type}</span>
        </div>
        <p className="muted">
          {vehicle.year} · Plate {vehicle.license_plate} · Requires {vehicle.license_requirement} licence
        </p>
        <div className="vcard__price">
          {rate != null ? (
            <>
              <div><strong>${rate}</strong><span className="muted"> / day</span></div>
              {days > 0 && (
                <div className="vcard__total">
                  ${rate * days} <span className="muted">for {days} day{days > 1 ? 's' : ''}</span>
                </div>
              )}
            </>
          ) : (
            <span className="muted">Rate shown at booking</span>
          )}
        </div>
        <button className="btn btn--block" disabled title="Sign in and booking arrive in Sprint 2 (UI-3)">
          Reserve — available after sign-in (Sprint 2)
        </button>
      </div>
    </article>
  );
}
