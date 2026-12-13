// Screen 3: make it, step by step (R12, R13). The barista who claimed the order
// sees what they need, then one large step at a time with a timer where the
// step has one, and finally "Mark ready". Progress is saved on every step, so
// another phone (or the guest's status screen) sees where they are.
import { useEffect, useMemo, useRef, useState } from 'react';
import { post, say } from '../lib/api';
import { amountText, choicesText, minSec, stepDetails } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { go, href } from '../lib/router';
import type { OrderView, Shelf } from '../lib/types';
import { Loading, Notice, Page } from '../ui';

export function Make({ orderId }: { orderId: string }) {
  const path = `/api/orders/${encodeURIComponent(orderId)}`;
  const { data: o, error, set } = useLoad<OrderView>(path);
  const { data: shelf } = useLoad<Shelf>('/api/shelf');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const [emailNote, setEmailNote] = useState<string>();

  const names = useMemo(() => {
    const m = new Map<string, string>();
    for (const i of [...(shelf?.machines ?? []), ...(shelf?.supplies ?? [])]) m.set(i.itemId, i.name);
    return m;
  }, [shelf]);
  const nameOf = (id: string) => names.get(id) ?? id;

  async function act(fn: () => Promise<OrderView | void>) {
    setBusy(true);
    setMessage(undefined);
    try {
      const next = await fn();
      if (next) set({ ...next, recipes: o?.recipes });
    } catch (err) {
      setMessage(say(err));
    } finally {
      setBusy(false);
    }
  }

  if (!o) {
    return (
      <Page title="Make it" back="/queue">
        <Notice kind="error">{error}</Notice>
        {!error && <Loading />}
      </Page>
    );
  }

  if (!o.claimedByMe) {
    return (
      <Page title={o.items[0]?.drinkName ?? 'Order'} back="/queue">
        <Notice>
          {o.claimedByName ? `${o.claimedByName} is making this one.` : 'Claim this order from the queue to make it.'}
        </Notice>
      </Page>
    );
  }

  const cur = o.currentStep ?? { item: 0, step: 0 };
  const item = o.items[cur.item];
  const recipe = o.recipes?.[cur.item];
  const steps = recipe?.steps ?? [];
  const drinkDone = cur.step >= item.stepCount;
  const lastDrink = cur.item >= o.items.length - 1;
  const allDone = drinkDone && lastDrink;

  const goStep = (itemNo: number, step: number) =>
    act(() => post<OrderView>(`/api/orders/${o.orderId}/step`, { item: itemNo, step }));

  return (
    <Page
      title={item.drinkName}
      kicker={o.items.length > 1 ? `Drink ${cur.item + 1} of ${o.items.length}` : undefined}
      back="/queue"
    >
      <span className="muted">
        For {o.forName}
        {choicesText(item.choices) ? ` · ${choicesText(item.choices)}` : ''}
      </span>
      {o.note && <Notice>Note from {o.placedByName}: {o.note}</Notice>}

      {o.status === 'claimed' && (
        <div className="progress" aria-label="Progress">
          <span className="muted small">
            {drinkDone ? `All ${item.stepCount} steps done` : `Step ${cur.step + 1} of ${item.stepCount}`}
          </span>
          <div className="bar">
            <div style={{ width: `${Math.round((Math.min(cur.step, item.stepCount) / Math.max(1, item.stepCount)) * 100)}%` }} />
          </div>
        </div>
      )}

      {recipe ? (
        <section className="card need" aria-label="You need">
          <div className="row between muted small">
            <span>You need</span>
            {recipe.glass && <span>{recipe.glass}</span>}
          </div>
          {recipe.ingredients.map((g, n) => (
            <div key={n} className="row between">
              <span>
                {nameOf(g.itemId)}
                {g.optional ? <span className="muted"> (optional)</span> : null}
              </span>
              <span className="muted">{amountText(g.amount, g.units)}</span>
            </div>
          ))}
        </section>
      ) : (
        <Notice>The recipe for this drink was deleted, so there are no steps to show.</Notice>
      )}

      {o.status === 'claimed' && (
        <ol className="steps" aria-label="Steps">
          {steps.map((s, n) => {
            const done = n < cur.step;
            const current = n === cur.step;
            const details = stepDetails(s, nameOf);
            return (
              <li key={n} className={current ? 'step now' : done ? 'step done' : 'step'}>
                <label className="step-line">
                  <input
                    type="checkbox"
                    checked={done}
                    disabled={busy}
                    onChange={() => goStep(cur.item, done ? n : n + 1)}
                    aria-label={`Step ${n + 1} done`}
                  />
                  <span>
                    {n + 1}. {s.action}
                    {details.length > 0 && <span className="details"> · {details.join(' · ')}</span>}
                  </span>
                </label>
                {current && s.timerSeconds && <Timer seconds={s.timerSeconds} />}
                {current && (
                  <button type="button" className="button primary" disabled={busy} onClick={() => goStep(cur.item, n + 1)}>
                    Done, next step
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}

      <Notice kind="error">{message}</Notice>
      {emailNote && <Notice kind="ok">{emailNote}</Notice>}

      {o.status === 'claimed' && drinkDone && !lastDrink && (
        <button type="button" className="button primary" disabled={busy} onClick={() => goStep(cur.item + 1, 0)}>
          Next drink: {o.items[cur.item + 1].drinkName}
        </button>
      )}
      {o.status === 'claimed' && allDone && (
        <button
          type="button"
          className="button go"
          disabled={busy}
          onClick={() =>
            act(async () => {
              const r = await post<OrderView>(`/api/orders/${o.orderId}/ready`);
              if (r.readyEmail === 'sent') setEmailNote(`Ready. ${o.placedByName} got an email too.`);
              if (r.readyEmail === 'failed') setEmailNote(`Ready. The email to ${o.placedByName} didn't go through, so let them know.`);
              return r;
            })
          }
        >
          Mark ready for {o.forName}
        </button>
      )}
      {o.status === 'ready' && (
        <>
          <Notice kind="ok">Ready for {o.forName}. Tap below once they have it.</Notice>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() =>
              act(async () => {
                await post(`/api/orders/${o.orderId}/picked-up`);
                go('/queue');
              })
            }
          >
            Picked up
          </button>
        </>
      )}
      {(o.status === 'picked_up' || o.status === 'cancelled') && (
        <Notice>
          This order is {o.status === 'picked_up' ? 'done' : 'cancelled'}. <a href={href('/queue')}>Back to the queue</a>
        </Notice>
      )}
    </Page>
  );
}

/** A countdown for steps like "pull a shot, about 30 seconds". */
export function Timer({ seconds }: { seconds: number }) {
  const [left, setLeft] = useState(seconds);
  const [running, setRunning] = useState(false);
  const tick = useRef<ReturnType<typeof setInterval> | undefined>(undefined);

  useEffect(() => {
    if (!running) return;
    tick.current = setInterval(() => {
      setLeft((l) => {
        if (l <= 1) {
          setRunning(false);
          navigator.vibrate?.(300);
          return 0;
        }
        return l - 1;
      });
    }, 1000);
    return () => clearInterval(tick.current);
  }, [running]);

  return (
    <div className="timer">
      <span className="clock" aria-live="polite">
        {minSec(left)}
      </span>
      <button
        type="button"
        className="button small"
        onClick={() => {
          if (running) setRunning(false);
          else {
            if (left === 0) setLeft(seconds);
            setRunning(true);
          }
        }}
      >
        {running ? 'Pause' : left === 0 ? 'Restart' : 'Start timer'}
      </button>
    </div>
  );
}
