const CLASS = {
  Available: 'badge badge--ok',
  'On Hold': 'badge badge--hold',
  Rented: 'badge badge--info',
  Maintenance: 'badge badge--warn',
  Unscheduled: 'badge',
};

export default function StatusBadge({ status }) {
  return <span className={CLASS[status] || 'badge'}>{status}</span>;
}
