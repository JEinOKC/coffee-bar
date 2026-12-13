// Screen 1: "What can we make?" Only drinks the shelf allows right now, with
// in-stock choices, a "For" name and Place order (R7, R8, R9).
import { useMemo, useState } from 'react';
import { post, say } from '../lib/api';
import { capital, categoryLabel } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { useMe } from '../lib/me';
import { go, href } from '../lib/router';
import type { Category, Menu, MenuDrink, OrderView } from '../lib/types';
import { Chip, Icon, Loading, Notice, Page } from '../ui';

export function MenuScreen() {
  const { data: menu, error, reload } = useLoad<Menu>('/api/menu');
  const [cat, setCat] = useState<Category | 'all'>('all');
  const [picked, setPicked] = useState<string>();

  const drinks = useMemo(
    () => (menu?.categories ?? []).filter((c) => cat === 'all' || c.category === cat).flatMap((c) => c.drinks),
    [menu, cat],
  );
  const all = menu?.categories.flatMap((c) => c.drinks) ?? [];
  const selected = all.find((d) => d.drinkId === picked);

  return (
    <Page
      kicker="Home coffee bar"
      title="What can we make?"
      action={
        <a className="round" href={href('/orders')} aria-label="My orders">
          <Icon name="receipt" />
        </a>
      }
    >
      <Notice kind="error">{error}</Notice>
      {!menu && !error && <Loading />}
      {menu && (
        <>
          <div className="chips" role="group" aria-label="Kinds of drink">
            <Chip on={cat === 'all'} onClick={() => setCat('all')}>
              All
            </Chip>
            {menu.categories.map((c) => (
              <Chip key={c.category} on={cat === c.category} onClick={() => setCat(c.category)}>
                {categoryLabel[c.category]}
              </Chip>
            ))}
          </div>
          <span className="muted small">Only drinks you have everything for right now</span>
          {all.length === 0 && <Notice>Nothing can be made right now. A barista can restock the shelf.</Notice>}
          <ul className="list" aria-label="Drinks">
            {drinks.map((d) => (
              <li key={d.drinkId}>
                <button type="button" className={'drink' + (d.drinkId === picked ? ' on' : '')} aria-pressed={d.drinkId === picked} onClick={() => setPicked(d.drinkId)}>
                  {d.photoKey && <img src={'/' + d.photoKey} alt="" className="thumb" />}
                  <span className="drink-text">
                    <span className="drink-name">{d.name}</span>
                    {(d.description || d.glass) && <span className="muted small">{d.description || d.glass}</span>}
                  </span>
                  {d.drinkId === picked && <span className="accent small strong">Selected</span>}
                </button>
              </li>
            ))}
          </ul>
          {selected && <OrderSheet key={selected.drinkId} drink={selected} onOut={reload} />}
        </>
      )}
    </Page>
  );
}

function OrderSheet({ drink, onOut }: { drink: MenuDrink; onOut: () => void }) {
  const { me } = useMe();
  const [choices, setChoices] = useState<Record<string, string>>(() =>
    Object.fromEntries(drink.choices.filter((g) => g.default).map((g) => [g.group, g.default!])),
  );
  const [forName, setForName] = useState(me.name);
  const [note, setNote] = useState('');
  const [email, setEmail] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  async function place() {
    setBusy(true);
    setError(undefined);
    try {
      const order = await post<OrderView>('/api/orders', {
        items: [{ drinkId: drink.drinkId, choices }],
        forName: forName.trim() || undefined,
        note: note.trim() || undefined,
        ...(email ? { emailWhenReady: true } : {}),
      });
      go(`/orders/${order.orderId}`);
    } catch (err) {
      setError(say(err));
      onOut();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sheet" aria-label={`Order ${drink.name}`}>
      <div className="row between baseline">
        <h2>{drink.name}</h2>
        {drink.glass && <span className="muted small">{drink.glass}</span>}
      </div>
      {drink.choices
        .filter((g) => g.options.length > 0)
        .map((g) => (
          <div key={g.group} className="field-row" role="group" aria-label={capital(g.group)}>
            <span className="field-label">{capital(g.group)}</span>
            <div className="chips">
              {g.options.map((o) => (
                <Chip key={o.label} on={choices[g.group] === o.label} onClick={() => setChoices({ ...choices, [g.group]: o.label })}>
                  {o.label}
                </Chip>
              ))}
            </div>
          </div>
        ))}
      <div className="field-row">
        <label className="field-label" htmlFor="forname">
          For
        </label>
        <input id="forname" value={forName} maxLength={60} placeholder="Who is it for?" onChange={(e) => setForName(e.target.value)} />
      </div>
      <div className="field-row">
        <label className="field-label" htmlFor="note">
          Note
        </label>
        <input id="note" value={note} maxLength={280} placeholder="Extra hot, half sweet…" onChange={(e) => setNote(e.target.value)} />
      </div>
      {me.features.readyEmail && (
        <label className="check">
          <input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} />
          Email me when it’s ready
        </label>
      )}
      <Notice kind="error">{error}</Notice>
      <button type="button" className="button primary" disabled={busy} onClick={place}>
        {busy ? 'Placing…' : 'Place order'}
      </button>
    </section>
  );
}
