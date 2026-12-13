// The guest's recent orders (R14, R15).
import { ago, choicesText, orderTitle, statusLabel } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { href } from '../lib/router';
import type { OrderView } from '../lib/types';
import { Loading, Notice, Page } from '../ui';

export function MyOrders() {
  const { data, error } = useLoad<{ orders: OrderView[] }>('/api/orders/mine');
  return (
    <Page title="My orders">
      <Notice kind="error">{error}</Notice>
      {!data && !error && <Loading />}
      {data && data.orders.length === 0 && (
        <Notice>
          No orders yet. <a href={href('/menu')}>Pick a drink</a>
        </Notice>
      )}
      <ul className="list">
        {data?.orders.map((o) => (
          <li key={o.orderId}>
            <a className="drink" href={href(`/orders/${o.orderId}`)}>
              <span className="drink-text">
                <span className="drink-name">{orderTitle(o)}</span>
                <span className="muted small">
                  For {o.forName} · {ago(o.createdAt)}
                  {o.items.length === 1 && choicesText(o.items[0].choices) ? ` · ${choicesText(o.items[0].choices)}` : ''}
                </span>
              </span>
              <span className={'badge status-' + o.status}>{statusLabel[o.status]}</span>
            </a>
          </li>
        ))}
      </ul>
    </Page>
  );
}
