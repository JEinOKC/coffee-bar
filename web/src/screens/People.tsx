// The People list: who may use the app and whether they are a barista, a
// guest or both. Sign-in is Cloudflare's; this list turns an email into roles.
import { useState } from 'react';
import { api, say } from '../lib/api';
import { useLoad } from '../lib/hooks';
import { useMe } from '../lib/me';
import type { Person, Role } from '../lib/types';
import { Chip, Icon, Loading, Notice, Page } from '../ui';

const ROLES: Role[] = ['barista', 'guest'];
const roleLabel: Record<Role, string> = { barista: 'Barista', guest: 'Guest' };

export function People() {
  const { me } = useMe();
  const { data, error, reload } = useLoad<{ people: Person[] }>('/api/people');
  const [message, setMessage] = useState<string>();

  async function save(p: Person) {
    setMessage(undefined);
    try {
      await api('PUT', `/api/people/${encodeURIComponent(p.email)}`, { name: p.name, roles: p.roles });
      await reload();
      return true;
    } catch (err) {
      setMessage(say(err));
      return false;
    }
  }

  async function remove(p: Person) {
    if (!window.confirm(`Remove ${p.name}? They won't be able to use the coffee bar.`)) return;
    setMessage(undefined);
    try {
      await api('DELETE', `/api/people/${encodeURIComponent(p.email)}`);
      await reload();
    } catch (err) {
      setMessage(say(err));
    }
  }

  return (
    <Page kicker="Barista" title="People" back="/me">
      <span className="muted small">
        Add the email each person signs in to Cloudflare with. They also need to be allowed on the app’s Cloudflare Access policy.
      </span>
      <Notice kind="error">{error ?? message}</Notice>
      {!data && !error && <Loading />}
      {data && data.people.length === 0 && (
        <Notice>The list is empty, so you’re let in as the first barista. Add yourself or someone else to start it.</Notice>
      )}
      <ul className="list" aria-label="People">
        {data?.people.map((p) => (
          <li key={p.email}>
            <PersonRow person={p} isMe={p.email === me.email} onSave={save} onRemove={remove} />
          </li>
        ))}
      </ul>
      <AddPerson onSave={save} />
    </Page>
  );
}

function RolePicker({ roles, onChange, name }: { roles: Role[]; onChange: (r: Role[]) => void; name: string }) {
  return (
    <div className="chips" role="group" aria-label={`Roles for ${name}`}>
      {ROLES.map((r) => (
        <Chip key={r} on={roles.includes(r)} onClick={() => onChange(roles.includes(r) ? roles.filter((x) => x !== r) : [...roles, r])}>
          {roleLabel[r]}
        </Chip>
      ))}
    </div>
  );
}

function PersonRow(props: { person: Person; isMe: boolean; onSave: (p: Person) => Promise<boolean>; onRemove: (p: Person) => void }) {
  const [p, setP] = useState(props.person);
  const changed = p.name !== props.person.name || p.roles.slice().sort().join() !== props.person.roles.slice().sort().join();
  return (
    <div className="card stack">
      <div className="row between">
        <input aria-label={`Name for ${props.person.email}`} value={p.name} maxLength={60} onChange={(e) => setP({ ...p, name: e.target.value })} />
        <button type="button" className="icon-button" aria-label={`Remove ${props.person.name}`} onClick={() => props.onRemove(props.person)}>
          <Icon name="trash" size={18} />
        </button>
      </div>
      <span className="muted small">
        {props.person.email}
        {props.isMe ? ' (you)' : ''}
      </span>
      <RolePicker roles={p.roles} name={props.person.name} onChange={(roles) => setP({ ...p, roles })} />
      {changed && (
        <button type="button" className="button small" onClick={() => props.onSave(p)}>
          Save {props.person.name}
        </button>
      )}
    </div>
  );
}

function AddPerson({ onSave }: { onSave: (p: Person) => Promise<boolean> }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [roles, setRoles] = useState<Role[]>(['guest']);
  return (
    <form
      className="card stack"
      aria-label="Add a person"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await onSave({ email: email.trim(), name: name.trim(), roles })) {
          setEmail('');
          setName('');
          setRoles(['guest']);
        }
      }}
    >
      <h2>Add a person</h2>
      <label className="field">
        <span className="field-label">Email</span>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@example.com" />
      </label>
      <label className="field">
        <span className="field-label">Name</span>
        <input required value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="What the app calls them" />
      </label>
      <RolePicker roles={roles} name="the new person" onChange={setRoles} />
      <button type="submit" className="button">
        Add
      </button>
    </form>
  );
}
