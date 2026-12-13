// Screen 2: the live order queue (R10). Any barista can claim an open order;
// the first tap wins (R11), and a claimed card shows who has it and their step.
import { useState } from 'react';
import { post, say } from '../lib/api';
import { ago, choicesText } from '../lib/format';
import { usePoll } from '../lib/hooks';
import { go, href } from '../lib/router';
import type { OrderView } from '../lib/types';
import { Chip, Loading, Notice, Page } from '../ui';
import { progressText } from './OrderStatus';

type Tab = 'open' | 'making' | 'ready';

export function Queue() {
  const { data, error, reload } = usePoll<{ orders: OrderView[] }>('/api/queue');
  const [tab, setTab] = useState<Tab>('open');
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState<string>();

  const orders = data?.orders ?? [];
  const byTab: Record<Tab, OrderView[]> = {
    open: orders.filter((o) => o.status === 'ordered'),
    making: orders.filter((o) => o.status === 'claimed'),
    ready: orders.filter((o) => o.status === 'ready'),
  };
  const shown = byTab[tab];

  async function claim(o: OrderView) {
    setBusy(o.orderId);
    setMessage(undefined);
    try {
      await post(`/api/orders/${o.orderId}/claim`);
      go(`/make/${o.orderId}`);
    } catch (err) {
      setMessage(say(err));
      await reload();
    } finally {
      setBusy(undefined);
    }
  }

  async function pickedUp(o: OrderView) {
    setBusy(o.orderId);
    setMessage(undefined);
    try {
      await post(`/api/orders/${o.orderId}/picked-up`);
      await reload();
    } catch (err) {
      setMessage(say(err));
    } finally {
      setBusy(undefined);
    }
  }

  return (
    <Page kicker="Barista" title="Orders">
      <div className="chips" role="group" aria-label="Which orders">
        <Chip on={tab === 'open'} onClick={() => setTab('open')}>
          Waiting ({byTab.open.length})
        </Chip>
        <Chip on={tab === 'making'} onClick={() => setTab('making')}>
          Making ({byTab.making.length})
        </Chip>
        <Chip on={tab === 'ready'} onClick={() => setTab('ready')}>
          Ready ({byTab.ready.length})
        </Chip>
      </div>
      <Notice kind="error">{error}</Notice>
      <Notice kind="error">{message}</Notice>
      {!data && !error && <Loading />}
      {data && shown.length === 0 && (
        <p className="muted">{tab === 'open' ? 'No orders waiting. Nice and quiet.' : tab === 'making' ? 'Nobody is making anything.' : 'Nothing waiting to be picked up.'}</p>
      )}
      <ul className="list" aria-label="Orders">
        {shown.map((o) => (
          <li key={o.orderId} className="card stack order-card">
            <div className="row between baseline">
              <strong>For {o.forName}</strong>
              <span className="muted small">{ago(o.createdAt)}</span>
            </div>
            {o.items.map((i, n) => (
              <div key={n}>
                {i.drinkName}
                {choicesText(i.choices) && <span className="muted"> · {choicesText(i.choices)}</span>}
              </div>
            ))}
            {o.note && <span className="muted small">Note: {o.note}</span>}
            {o.status === 'ordered' && (
              <button type="button" className="button primary" disabled={busy === o.orderId} onClick={() => claim(o)}>
                Claim and make it
              </button>
            )}
            {o.status === 'claimed' && (
              <div className="row between">
                <span className="muted small">
                  {o.claimedByMe ? 'You are making it' : `${o.claimedByName} is making it`}
                  {progressText(o) ? ` · ${progressText(o)}` : ''}
                </span>
                {o.claimedByMe && (
                  <a className="button small" href={href(`/make/${o.orderId}`)}>
                    Continue
                  </a>
                )}
              </div>
            )}
            {o.status === 'ready' && (
              <div className="row between">
                <span className="muted small">Made by {o.claimedByMe ? 'you' : o.claimedByName}</span>
                {o.claimedByMe && (
                  <button type="button" className="button small" disabled={busy === o.orderId} onClick={() => pickedUp(o)}>
                    Picked up
                  </button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </Page>
  );
}
