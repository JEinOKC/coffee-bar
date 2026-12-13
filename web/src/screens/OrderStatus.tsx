// Screen 5: the order's progress, updating by itself (R14), with cancel while
// nobody has claimed it and "order again" (R15).
import { useState } from 'react';
import { post, say } from '../lib/api';
import { choicesText, clockTime, statusLabel } from '../lib/format';
import { usePoll } from '../lib/hooks';
import { useMe } from '../lib/me';
import { go, href } from '../lib/router';
import type { OrderView } from '../lib/types';
import { Loading, Notice, Page } from '../ui';

export function OrderStatus({ orderId }: { orderId: string }) {
  const { isGuest } = useMe();
  const { data: o, error, set } = usePoll<OrderView>(`/api/orders/${encodeURIComponent(orderId)}`);
  const [actionError, setActionError] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function act(fn: () => Promise<void>) {
    setBusy(true);
    setActionError(undefined);
    try {
      await fn();
    } catch (err) {
      setActionError(say(err));
    } finally {
      setBusy(false);
    }
  }

  if (!o) {
    return (
      <Page title="Your order" back={isGuest ? '/orders' : '/queue'}>
        <Notice kind="error">{error}</Notice>
        {!error && <Loading />}
      </Page>
    );
  }

  const stages = [
    { key: 'ordered', label: 'Ordered', at: o.createdAt, done: true },
    {
      key: 'claimed',
      label: o.claimedByName ? `${o.claimedByName} is making it` : 'A barista picks it up',
      at: o.claimedAt,
      done: !!o.claimedAt,
    },
    { key: 'ready', label: 'Ready to pick up', at: o.readyAt, done: !!o.readyAt },
    { key: 'picked_up', label: 'Picked up', at: o.pickedUpAt, done: !!o.pickedUpAt },
  ];
  const progress = progressText(o);

  return (
    <Page title={statusLabel[o.status]} kicker={`Order for ${o.forName}`} back={isGuest ? '/orders' : '/queue'}>
      <Notice kind="error">{error}</Notice>
      <section className="card stack">
        {o.items.map((i, n) => (
          <div key={n}>
            <strong>{i.drinkName}</strong>
            {choicesText(i.choices) && <span className="muted"> · {choicesText(i.choices)}</span>}
          </div>
        ))}
        {o.note && <span className="muted small">Note: {o.note}</span>}
      </section>

      {o.status === 'cancelled' ? (
        <Notice>This order was cancelled{o.cancelledAt ? ` at ${clockTime(o.cancelledAt)}` : ''}.</Notice>
      ) : (
        <ol className="timeline" aria-label="Progress">
          {stages.map((s) => (
            <li key={s.key} className={s.done ? 'done' : o.status === s.key ? 'now' : ''}>
              <span className="dot" aria-hidden="true" />
              <span className="stage">
                <span>{s.label}</span>
                {s.at && <span className="muted small">{clockTime(s.at)}</span>}
                {s.key === 'claimed' && o.status === 'claimed' && progress && <span className="muted small">{progress}</span>}
              </span>
            </li>
          ))}
        </ol>
      )}

      {o.status === 'ready' && <Notice kind="ok">Your drink is ready. Come and get it!</Notice>}
      {o.emailWhenReady && o.status !== 'ready' && o.status !== 'picked_up' && o.status !== 'cancelled' && (
        <span className="muted small">We’ll email you when it’s ready.</span>
      )}
      <Notice kind="error">{actionError}</Notice>

      <div className="stack">
        {o.claimedByMe && (o.status === 'claimed' || o.status === 'ready') && (
          <a className="button primary" href={href(`/make/${o.orderId}`)}>
            Open the make view
          </a>
        )}
        {o.status === 'ordered' && (
          <button
            type="button"
            className="button danger"
            disabled={busy}
            onClick={() => act(async () => set(await post<OrderView>(`/api/orders/${o.orderId}/cancel`)))}
          >
            Cancel this order
          </button>
        )}
        {o.mine && isGuest && (o.status === 'picked_up' || o.status === 'ready' || o.status === 'cancelled') && (
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={() =>
              act(async () => {
                const again = await post<OrderView>(`/api/orders/${o.orderId}/reorder`);
                go(`/orders/${again.orderId}`);
              })
            }
          >
            Order the same again
          </button>
        )}
        {isGuest && (
          <a className="button ghost" href={href('/menu')}>
            Order another drink
          </a>
        )}
      </div>
    </Page>
  );
}

/** "Step 2 of 5" while a barista works through it. */
export function progressText(o: Pick<OrderView, 'currentStep' | 'items'>): string | undefined {
  if (!o.currentStep) return undefined;
  const item = o.items[o.currentStep.item];
  if (!item) return undefined;
  const of = o.items.length > 1 ? ` of ${item.drinkName}` : '';
  if (o.currentStep.step >= item.stepCount) return `All ${item.stepCount} steps done${of}`;
  return `Step ${o.currentStep.step + 1} of ${item.stepCount}${of}`;
}
