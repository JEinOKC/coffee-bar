// Screen 6: the shelf (R4, R5, R6, R16). Machines are working or out, supplies
// have a rough level, and low or out items are flagged with how many drinks
// they hide. The shopping list says what to buy to unlock drinks.
import { useState } from 'react';
import { api, post, say } from '../lib/api';
import { levelLabel } from '../lib/format';
import { useLoad } from '../lib/hooks';
import type { Level, Shelf, ShelfView, ShoppingRow } from '../lib/types';
import { Chip, Icon, Loading, Notice, Page } from '../ui';

const LEVELS: Level[] = ['just_refilled', 'plenty', 'low', 'out'];

export function ShelfScreen() {
  const { data, error, reload } = useLoad<Shelf>('/api/shelf');
  const { data: shopping, reload: reloadShopping } = useLoad<{ items: ShoppingRow[] }>('/api/shopping-list');
  const [message, setMessage] = useState<string>();

  async function change(fn: () => Promise<unknown>) {
    setMessage(undefined);
    try {
      await fn();
      await Promise.all([reload(), reloadShopping()]);
    } catch (err) {
      setMessage(say(err));
    }
  }

  const patch = (i: ShelfView, body: Record<string, unknown>) => change(() => api('PATCH', `/api/shelf/${i.itemId}`, body));
  const remove = (i: ShelfView) => {
    if (!window.confirm(`Remove ${i.name} from the shelf?`)) return;
    void change(() => api('DELETE', `/api/shelf/${i.itemId}`));
  };

  const groups = new Map<string, ShelfView[]>();
  for (const s of data?.supplies ?? []) {
    const g = s.group || 'Other';
    groups.set(g, [...(groups.get(g) ?? []), s]);
  }

  return (
    <Page kicker="Barista" title="Shelf">
      <Notice kind="error">{error ?? message}</Notice>
      {!data && !error && <Loading />}
      {data && (
        <>
          <section className={'card stack' + (data.restock.length ? ' warn' : '')} aria-label="Needs restocking">
            <h2>{data.restock.length ? `${data.restock.length} need restocking` : 'Everything is stocked'}</h2>
            {(shopping?.items ?? []).map((r) => (
              <div key={r.itemId} className="small">
                <strong className={r.flag === 'out' ? 'warn-text' : 'accent'}>{r.name}</strong> {r.flag === 'out' ? 'is out' : 'is low'}
                {r.unlocks.length > 0 && <span className="muted"> · buying it brings back {r.unlocks.join(', ')}</span>}
                {r.alsoBlocks.length > 0 && <span className="muted"> · also needed for {r.alsoBlocks.join(', ')}</span>}
                {r.keepsOnMenu.length > 0 && <span className="muted"> · keeps {r.keepsOnMenu.join(', ')} on the menu</span>}
              </div>
            ))}
          </section>

          <section className="stack" aria-label="Machines">
            <h2>Machines</h2>
            {data.machines.length === 0 && <span className="muted small">No machines yet.</span>}
            {data.machines.map((m) => (
              <div key={m.itemId} className="card shelf-row">
                <div className="shelf-name">
                  <strong>{m.name}</strong>
                  <Usage i={m} />
                </div>
                <div className="chips" role="group" aria-label={`${m.name} state`}>
                  <Chip on={m.state === 'working'} onClick={() => patch(m, { state: 'working' })}>
                    Working
                  </Chip>
                  <Chip on={m.state === 'out'} onClick={() => patch(m, { state: 'out' })}>
                    Out
                  </Chip>
                </div>
                <RemoveButton i={m} onRemove={remove} />
              </div>
            ))}
          </section>

          {[...groups.entries()].map(([g, items]) => (
            <section key={g} className="stack" aria-label={g}>
              <h2>{g}</h2>
              {items.map((s) => (
                <div key={s.itemId} className={'card shelf-row' + (s.flag ? ' flag-' + s.flag : '')}>
                  <div className="shelf-name">
                    <strong>{s.name}</strong>
                    <Usage i={s} />
                  </div>
                  <div className="chips levels" role="group" aria-label={`${s.name} level`}>
                    {LEVELS.map((l) => (
                      <Chip key={l} on={s.level === l} onClick={() => patch(s, { level: l })}>
                        {levelLabel[l]}
                      </Chip>
                    ))}
                  </div>
                  <RemoveButton i={s} onRemove={remove} />
                </div>
              ))}
            </section>
          ))}

          <AddItem onAdd={(body) => change(() => post('/api/shelf', body))} groups={[...groups.keys()]} />
        </>
      )}
    </Page>
  );
}

function Usage({ i }: { i: ShelfView }) {
  if (i.hides > 0) return <span className="small warn-text">Hides {i.hides === 1 ? '1 drink' : `${i.hides} drinks`}</span>;
  if (i.usedBy > 0) return <span className="muted small">Used by {i.usedBy === 1 ? '1 drink' : `${i.usedBy} drinks`}</span>;
  return <span className="muted small">Not used by any drink</span>;
}

function RemoveButton({ i, onRemove }: { i: ShelfView; onRemove: (i: ShelfView) => void }) {
  return (
    <button type="button" className="icon-button" aria-label={`Remove ${i.name}`} onClick={() => onRemove(i)}>
      <Icon name="trash" size={18} />
    </button>
  );
}

function AddItem({ onAdd, groups }: { onAdd: (body: Record<string, unknown>) => Promise<void>; groups: string[] }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'supply' | 'machine'>('supply');
  const [group, setGroup] = useState('');
  return (
    <form
      className="card stack"
      aria-label="Add to the shelf"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name.trim()) return;
        await onAdd({ name: name.trim(), kind, ...(group.trim() && kind === 'supply' ? { group: group.trim() } : {}) });
        setName('');
      }}
    >
      <h2>Add to the shelf</h2>
      <div className="chips">
        <Chip on={kind === 'supply'} onClick={() => setKind('supply')}>
          Supply
        </Chip>
        <Chip on={kind === 'machine'} onClick={() => setKind('machine')}>
          Machine
        </Chip>
      </div>
      <label className="field">
        <span className="field-label">Name</span>
        <input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder={kind === 'machine' ? 'Milk frother' : 'Caramel syrup'} />
      </label>
      {kind === 'supply' && (
        <label className="field">
          <span className="field-label">Group</span>
          <input value={group} maxLength={30} list="shelf-groups" onChange={(e) => setGroup(e.target.value)} placeholder="Syrup" />
          <datalist id="shelf-groups">
            {groups.map((g) => (
              <option key={g} value={g} />
            ))}
          </datalist>
        </label>
      )}
      <button type="submit" className="button">
        Add
      </button>
    </form>
  );
}
