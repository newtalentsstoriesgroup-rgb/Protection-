'use client';
// Small shared UI primitives: header, badge, states, table, modal, confirm dialog, pager.

export function fmtDate(v) {
  if (!v) return '-';
  const d = v.toDate ? v.toDate() : new Date(v);
  return Number.isNaN(d.getTime()) ? '-' : d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
}

export function PageHeader({ title, subtitle, children }) {
  return (
    <div className="page-head">
      <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
      <div className="row">{children}</div>
    </div>
  );
}

export const Badge = ({ value, children }) => <span className={`badge ${value || ''}`}>{children ?? String(value || '-').replace(/_/g, ' ')}</span>;

export function Notice({ kind = '', children }) {
  return children ? <div className={`notice ${kind}`} role={kind === 'err' ? 'alert' : 'status'}>{children}</div> : null;
}

/** Loading / error / empty states for list pages. */
export function ListState({ loading, error, empty, emptyText = 'Nothing here yet.', onRetry, count = 0 }) {
  if (error) return <div className="state err">{error} {onRetry && <button className="btn sm ghost" onClick={onRetry}>Retry</button>}</div>;
  if (loading && !count) return <div className="state"><div className="spinner" />Loading…</div>;
  if (empty && !loading) return <div className="state">{emptyText}</div>;
  return null;
}

export function Table({ columns, rows, onRowClick, rowKey = (r) => r.id }) {
  return (
    <div className="table-wrap">
      <table>
        <thead><tr>{columns.map((c) => <th key={c.label}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={rowKey(r)} className={onRowClick ? 'click' : ''} onClick={onRowClick ? () => onRowClick(r) : undefined}>
              {columns.map((c) => <td key={c.label} className={c.className}>{c.render ? c.render(r) : r[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LoadMore({ hasMore, loading, onClick }) {
  return hasMore ? <div className="row" style={{ justifyContent: 'center', margin: '14px 0' }}><button className="btn ghost" disabled={loading} onClick={onClick}>{loading ? 'Loading…' : 'Load more'}</button></div> : null;
}

export function Modal({ title, onClose, children, small }) {
  return (
    <div className="overlay" onClick={onClose}>
      <div className={`modal ${small ? 'small' : ''}`} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 12 }}>
          <h2>{title}</h2><button className="btn sm ghost" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function ConfirmDialog({ open, title = 'Please confirm', message, confirmText = 'Confirm', danger, onConfirm, onCancel }) {
  if (!open) return null;
  return (
    <Modal title={title} onClose={onCancel} small>
      <p>{message}</p>
      <div className="row end"><button className="btn ghost" onClick={onCancel}>Cancel</button><button className={`btn ${danger ? 'accent' : ''}`} onClick={onConfirm}>{confirmText}</button></div>
    </Modal>
  );
}

export const Field = ({ label, children }) => <label>{label}{children}</label>;
