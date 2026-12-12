import './admin-skeleton.css';

export default function AdminLoader({ label = 'Loading workspace' }) {
  return (
    <div className="ts-admin-loading" role="status" aria-live="polite" aria-label={label}>
      <span className="ts-admin-loading-label">{label}</span>
      <div className="ts-admin-skeleton" aria-hidden="true">
        <div className="ts-admin-skeleton-toolbar"><i /><i /><i /></div>
        <div className="ts-admin-skeleton-metrics"><i /><i /><i /><i /></div>
        <div className="ts-admin-skeleton-board">
          <section><b /><i /><i /><i /></section>
          <section><b /><i /><i /><i /></section>
          <section><b /><i /><i /><i /></section>
        </div>
      </div>
    </div>
  );
}
