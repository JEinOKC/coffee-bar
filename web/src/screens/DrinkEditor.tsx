// Screen 4: design a drink (R1, R2). Name, kind, glass, machines, ingredients
// from the shelf with amounts, one action per step (with an optional
// ingredient, tool, timer and temperature) and choices such as milk or syrup.
import { useEffect, useState } from 'react';
import { api, post, say } from '../lib/api';
import { categoryLabel } from '../lib/format';
import { useLoad } from '../lib/hooks';
import { useMe } from '../lib/me';
import { go } from '../lib/router';
import type { Category, ChoiceGroup, DrinkDetail, DrinkView, Ingredient, Shelf, ShelfView, Step } from '../lib/types';
import { Icon, Loading, Notice, Page } from '../ui';

const CATEGORIES = Object.keys(categoryLabel) as Category[];

interface Form {
  name: string;
  description: string;
  category: Category;
  glass: string;
  photoKey?: string;
  tools: string[];
  ingredients: Ingredient[];
  steps: Step[];
  choices: ChoiceGroup[];
}

const blank: Form = {
  name: '',
  description: '',
  category: 'espresso',
  glass: '',
  tools: [],
  ingredients: [],
  steps: [{ action: '' }],
  choices: [],
};

function fromDrink(d: DrinkDetail): Form {
  return {
    name: d.name,
    description: d.description ?? '',
    category: d.category,
    glass: d.glass ?? '',
    photoKey: d.photoKey,
    tools: d.tools ?? [],
    ingredients: d.ingredients,
    steps: d.steps,
    choices: d.allChoices,
  };
}

/** What the API takes: empty text and empty numbers left out. */
function toBody(f: Form) {
  const clean = <T extends object>(o: T) =>
    Object.fromEntries(Object.entries(o).filter(([, v]) => v !== '' && v !== undefined && !(typeof v === 'number' && Number.isNaN(v))));
  return {
    name: f.name.trim(),
    description: f.description.trim() || undefined,
    category: f.category,
    glass: f.glass.trim() || undefined,
    photoKey: f.photoKey,
    tools: f.tools,
    ingredients: f.ingredients.filter((i) => i.itemId).map(clean),
    steps: f.steps.filter((s) => s.action.trim()).map((s) => clean({ ...s, action: s.action.trim() })),
    choices: f.choices
      .filter((g) => g.group.trim())
      .map((g) => ({
        group: g.group.trim().toLowerCase(),
        options: g.options.filter((o) => o.label.trim()).map((o) => clean({ label: o.label.trim(), itemId: o.itemId })),
        ...(g.default ? { default: g.default } : {}),
      })),
  };
}

const num = (v: string) => (v === '' ? undefined : Number(v));

export function DrinkEditor({ drinkId }: { drinkId?: string }) {
  const { me } = useMe();
  const { data: shelf, error: shelfError } = useLoad<Shelf>('/api/shelf');
  const { data: drink, error: drinkError } = useLoad<DrinkDetail>(drinkId ? `/api/drinks/${encodeURIComponent(drinkId)}` : undefined);
  const [f, setF] = useState<Form | undefined>(drinkId ? undefined : blank);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();

  useEffect(() => {
    if (drink) setF(fromDrink(drink));
  }, [drink]);

  const error = shelfError ?? drinkError;
  if (!f || !shelf) {
    return (
      <Page title={drinkId ? 'Edit drink' : 'New drink'} back="/drinks">
        <Notice kind="error">{error}</Notice>
        {!error && <Loading />}
      </Page>
    );
  }

  const machines = shelf.machines;
  const supplies = shelf.supplies;
  const everything: ShelfView[] = [...supplies, ...machines];
  const up = (patch: Partial<Form>) => setF({ ...f, ...patch });
  const setAt = <T,>(list: T[], n: number, v: T) => list.map((x, i) => (i === n ? v : x));
  const move = <T,>(list: T[], n: number, by: number) => {
    const to = n + by;
    if (to < 0 || to >= list.length) return list;
    const copy = list.slice();
    [copy[n], copy[to]] = [copy[to], copy[n]];
    return copy;
  };

  async function save() {
    setBusy(true);
    setMessage(undefined);
    try {
      const body = toBody(f!);
      if (drinkId) await api<DrinkView>('PUT', `/api/drinks/${drinkId}`, body);
      else await post<DrinkView>('/api/drinks', body);
      go('/drinks');
    } catch (err) {
      setMessage(say(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!drinkId || !window.confirm(`Delete ${f!.name}? This can't be undone.`)) return;
    setBusy(true);
    setMessage(undefined);
    try {
      await api('DELETE', `/api/drinks/${drinkId}`);
      go('/drinks');
    } catch (err) {
      setMessage(say(err));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    setMessage(undefined);
    try {
      const u = await post<{ uploadUrl: string; photoKey: string; headers: Record<string, string> }>('/api/photos', {
        contentType: file.type,
        size: file.size,
      });
      const res = await fetch(u.uploadUrl, { method: 'PUT', headers: u.headers, body: file });
      if (!res.ok) throw new Error('upload failed');
      up({ photoKey: u.photoKey });
    } catch (err) {
      setMessage(err instanceof Error && err.message === 'upload failed' ? 'The photo did not upload. Try a smaller JPEG, PNG or WebP.' : say(err));
    }
  }

  const itemSelect = (value: string | undefined, onChange: (v: string | undefined) => void, label: string, from: ShelfView[], none = 'None') => (
    <select aria-label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)}>
      <option value="">{none}</option>
      {from.map((i) => (
        <option key={i.itemId} value={i.itemId}>
          {i.name}
          {i.flag === 'out' ? ' (out)' : ''}
        </option>
      ))}
    </select>
  );

  return (
    <Page title={drinkId ? 'Edit drink' : 'New drink'} kicker="Barista" back="/drinks">
      <section className="card stack">
        <label className="field">
          <span className="field-label">Name</span>
          <input value={f.name} maxLength={60} onChange={(e) => up({ name: e.target.value })} placeholder="Vanilla oat latte" />
        </label>
        <label className="field">
          <span className="field-label">Kind</span>
          <select value={f.category} onChange={(e) => up({ category: e.target.value as Category })}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {categoryLabel[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span className="field-label">Glass or cup</span>
          <input value={f.glass} maxLength={40} onChange={(e) => up({ glass: e.target.value })} placeholder="Mug" />
        </label>
        <label className="field">
          <span className="field-label">Description</span>
          <input value={f.description} maxLength={500} onChange={(e) => up({ description: e.target.value })} placeholder="Shown on the menu" />
        </label>
        {me.features.photos && (
          <label className="field">
            <span className="field-label">Photo</span>
            {f.photoKey && <img src={'/' + f.photoKey} alt="" className="thumb big" />}
            <input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
          </label>
        )}
      </section>

      <section className="card stack" aria-label="Machines">
        <h2>Machines and tools</h2>
        {machines.length === 0 && <span className="muted small">Add machines on the Shelf screen.</span>}
        <div className="chips">
          {machines.map((m) => {
            const on = f.tools.includes(m.itemId);
            return (
              <button
                key={m.itemId}
                type="button"
                className={'chip' + (on ? ' on' : '')}
                aria-pressed={on}
                onClick={() => up({ tools: on ? f.tools.filter((t) => t !== m.itemId) : [...f.tools, m.itemId] })}
              >
                {m.name}
              </button>
            );
          })}
        </div>
      </section>

      <section className="card stack" aria-label="Ingredients">
        <h2>Ingredients</h2>
        {f.ingredients.map((g, n) => (
          <div key={n} className="editor-row">
            {itemSelect(g.itemId, (v) => up({ ingredients: setAt(f.ingredients, n, { ...g, itemId: v ?? '' }) }), `Ingredient ${n + 1}`, supplies, 'Pick from the shelf')}
            <div className="row">
              <input aria-label={`Amount for ingredient ${n + 1}`} inputMode="decimal" className="short" value={g.amount ?? ''} placeholder="18" onChange={(e) => up({ ingredients: setAt(f.ingredients, n, { ...g, amount: num(e.target.value) }) })} />
              <input aria-label={`Units for ingredient ${n + 1}`} className="short" value={g.units ?? ''} placeholder="g" maxLength={20} onChange={(e) => up({ ingredients: setAt(f.ingredients, n, { ...g, units: e.target.value || undefined }) })} />
              <label className="check small">
                <input type="checkbox" checked={!!g.optional} onChange={(e) => up({ ingredients: setAt(f.ingredients, n, { ...g, optional: e.target.checked || undefined }) })} />
                Optional
              </label>
              <button type="button" className="icon-button" aria-label={`Remove ingredient ${n + 1}`} onClick={() => up({ ingredients: f.ingredients.filter((_, i) => i !== n) })}>
                <Icon name="trash" size={18} />
              </button>
            </div>
          </div>
        ))}
        <button type="button" className="button small ghost" onClick={() => up({ ingredients: [...f.ingredients, { itemId: '' }] })}>
          Add an ingredient
        </button>
      </section>

      <section className="card stack" aria-label="Steps">
        <h2>Steps</h2>
        <span className="muted small">One action per step. Add a timer for anything you time.</span>
        {f.steps.map((s, n) => (
          <div key={n} className="editor-row">
            <div className="row between">
              <strong className="small">Step {n + 1}</strong>
              <div className="row">
                <button type="button" className="icon-button" aria-label={`Move step ${n + 1} up`} onClick={() => up({ steps: move(f.steps, n, -1) })}>
                  <Icon name="up" size={18} />
                </button>
                <button type="button" className="icon-button" aria-label={`Move step ${n + 1} down`} onClick={() => up({ steps: move(f.steps, n, 1) })}>
                  <Icon name="down" size={18} />
                </button>
                <button type="button" className="icon-button" aria-label={`Remove step ${n + 1}`} onClick={() => up({ steps: f.steps.filter((_, i) => i !== n) })}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            </div>
            <textarea aria-label={`Step ${n + 1}`} value={s.action} maxLength={280} rows={2} placeholder="Pull a double shot into the cup." onChange={(e) => up({ steps: setAt(f.steps, n, { ...s, action: e.target.value }) })} />
            <div className="row wrap">
              {itemSelect(s.itemId, (v) => up({ steps: setAt(f.steps, n, { ...s, itemId: v }) }), `Ingredient for step ${n + 1}`, supplies, 'No ingredient')}
              {itemSelect(s.toolId, (v) => up({ steps: setAt(f.steps, n, { ...s, toolId: v }) }), `Tool for step ${n + 1}`, machines, 'No tool')}
            </div>
            <div className="row wrap">
              <input aria-label={`Amount for step ${n + 1}`} inputMode="decimal" className="short" value={s.amount ?? ''} placeholder="Amount" onChange={(e) => up({ steps: setAt(f.steps, n, { ...s, amount: num(e.target.value) }) })} />
              <input aria-label={`Units for step ${n + 1}`} className="short" value={s.units ?? ''} placeholder="ml" maxLength={20} onChange={(e) => up({ steps: setAt(f.steps, n, { ...s, units: e.target.value || undefined }) })} />
              <input aria-label={`Timer seconds for step ${n + 1}`} inputMode="numeric" className="short" value={s.timerSeconds ?? ''} placeholder="Timer s" onChange={(e) => up({ steps: setAt(f.steps, n, { ...s, timerSeconds: num(e.target.value) }) })} />
              <input aria-label={`Temperature for step ${n + 1}`} className="short" value={s.temperature ?? ''} placeholder="65 °C" maxLength={30} onChange={(e) => up({ steps: setAt(f.steps, n, { ...s, temperature: e.target.value || undefined }) })} />
            </div>
          </div>
        ))}
        <button type="button" className="button small ghost" onClick={() => up({ steps: [...f.steps, { action: '' }] })}>
          Add a step
        </button>
      </section>

      <section className="card stack" aria-label="Choices">
        <h2>Choices for guests</h2>
        <span className="muted small">Like milk or syrup. Options that are out of stock are hidden from guests.</span>
        {f.choices.map((g, n) => (
          <div key={n} className="editor-row">
            <div className="row">
              <input aria-label={`Choice ${n + 1} name`} value={g.group} maxLength={30} placeholder="milk" onChange={(e) => up({ choices: setAt(f.choices, n, { ...g, group: e.target.value }) })} />
              <button type="button" className="icon-button" aria-label={`Remove choice ${n + 1}`} onClick={() => up({ choices: f.choices.filter((_, i) => i !== n) })}>
                <Icon name="trash" size={18} />
              </button>
            </div>
            {g.options.map((o, m) => (
              <div key={m} className="row">
                <input aria-label={`Option ${m + 1} of choice ${n + 1}`} value={o.label} maxLength={40} placeholder="Oat" onChange={(e) => up({ choices: setAt(f.choices, n, { ...g, options: setAt(g.options, m, { ...o, label: e.target.value }) }) })} />
                {itemSelect(o.itemId, (v) => up({ choices: setAt(f.choices, n, { ...g, options: setAt(g.options, m, { ...o, itemId: v }) }) }), `Shelf item for option ${m + 1} of choice ${n + 1}`, everything, 'Always there')}
                <label className="check small">
                  <input type="radio" name={`default-${n}`} checked={g.default === o.label && !!o.label} onChange={() => up({ choices: setAt(f.choices, n, { ...g, default: o.label }) })} />
                  Default
                </label>
                <button type="button" className="icon-button" aria-label={`Remove option ${m + 1} of choice ${n + 1}`} onClick={() => up({ choices: setAt(f.choices, n, { ...g, options: g.options.filter((_, i) => i !== m), default: g.default === o.label ? undefined : g.default }) })}>
                  <Icon name="trash" size={18} />
                </button>
              </div>
            ))}
            <button type="button" className="button small ghost" onClick={() => up({ choices: setAt(f.choices, n, { ...g, options: [...g.options, { label: '' }] }) })}>
              Add an option
            </button>
          </div>
        ))}
        <button type="button" className="button small ghost" onClick={() => up({ choices: [...f.choices, { group: '', options: [{ label: '' }] }] })}>
          Add a choice
        </button>
      </section>

      <Notice kind="error">{message}</Notice>
      <div className="stack">
        <button type="button" className="button primary" disabled={busy} onClick={save}>
          {drinkId ? 'Save changes' : 'Save to the menu'}
        </button>
        {drinkId && (
          <button type="button" className="button danger" disabled={busy} onClick={remove}>
            Delete this drink
          </button>
        )}
      </div>
    </Page>
  );
}
