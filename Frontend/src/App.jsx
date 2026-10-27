import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import BrowseVehicles from './pages/BrowseVehicles.jsx';
import StaffVehicles from './pages/StaffVehicles.jsx';
import { api, usingMock } from './api/client.js';

export default function App() {
  return (
    <div className="app">
      <nav className="nav">
        <div className="nav__inner">
          <NavLink to="/" className="brand">DriveEasy<span>.</span></NavLink>
          <div className="nav__links">
            <NavLink to="/" end>Browse cars</NavLink>
            <NavLink to="/staff">Staff · Fleet</NavLink>
          </div>
        </div>
      </nav>

      <main className="container">
        <Routes>
          <Route path="/" element={<BrowseVehicles />} />
          <Route path="/staff" element={<StaffVehicles />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <footer className="footer container">
        <span>CP317A · Sprint 1 prototype · UI-1, UI-2, REP-2</span>
        {usingMock && (
          <span>
            Demo data ·{' '}
            <button
              className="linkbtn"
              onClick={() => { api.resetDemoData(); window.location.reload(); }}
            >
              reset
            </button>
          </span>
        )}
      </footer>
    </div>
  );
}
