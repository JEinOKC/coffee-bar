// Every drink, on the menu or not and why not (R1), with edit, copy (R3) and new.
import { useState } from 'react';
import { post, say } from '../lib/api';
import { categoryLabel } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { go, href } from '../lib/router';
import type { DrinkView } from '../lib/types';
import { Icon, Loading, Notice, Page } from '../ui';

export function Drinks() {
  const { data, error } = useLoad<{ drinks: DrinkView[] }>('/api/drinks');
  const [message, setMessage] = useState<string>();

  async function copy(d: DrinkView) {
    setMessage(undefined);
    try {
      const c = await post<DrinkView>(`/api/drinks/${d.drinkId}/copy`);
      go(`/drinks/${c.drinkId}/edit`);
    } catch (err) {
      setMessage(say(err));
    }
  }

  return (
    <Page
      kicker="Barista"
      title="Drinks"
      action={
        <a className="round accent-bg" href={href('/drinks/new')} aria-label="New drink">
          <Icon name="plus" />
        </a>
      }
    >
      <Notice kind="error">{error ?? message}</Notice>
      {!data && !error && <Loading />}
      {data && data.drinks.length === 0 && (
        <Notice>
          No drinks yet. <a href={href('/drinks/new')}>Design the first one</a>
        </Notice>
      )}
      <ul className="list" aria-label="All drinks">
        {data?.drinks.map((d) => (
          <li key={d.drinkId} className="card stack">
            <div className="row between baseline">
              <strong>{d.name}</strong>
              <span className="muted small">{categoryLabel[d.category]}</span>
            </div>
            {d.makeable ? (
              <span className="small ok-text">On the menu</span>
            ) : (
              <span className="small warn-text">Off the menu: {d.missing.join(', ')} out</span>
            )}
            <div className="row">
              <a className="button small" href={href(`/drinks/${d.drinkId}/edit`)} aria-label={`Edit ${d.name}`}>
                Edit
              </a>
              <button type="button" className="button small ghost" onClick={() => copy(d)} aria-label={`Copy ${d.name}`}>
                Copy
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Page>
  );
}
