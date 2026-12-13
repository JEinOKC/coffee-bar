// Screen 7: who is signed in and what they can do. Sign-in itself is Cloudflare's.
import { useMe } from '../lib/me';
import { href } from '../lib/router';
import { Page } from '../ui';

export function Start() {
  const { me, isBarista, isGuest } = useMe();
  return (
    <Page kicker="Home coffee bar" title={`Hi, ${me.name}`}>
      <section className="card stack">
        <span className="muted small">Signed in through Cloudflare as</span>
        <strong>{me.email}</strong>
        <div className="row wrap">
          {me.roles.map((r) => (
            <span key={r} className="badge">
              {r === 'barista' ? 'Barista' : 'Guest'}
            </span>
          ))}
        </div>
      </section>
      <div className="stack">
        {isGuest && (
          <a className="button primary" href={href('/menu')}>
            Order a drink
          </a>
        )}
        {isBarista && (
          <a className="button" href={href('/queue')}>
            Go to the order queue
          </a>
        )}
        {isBarista && (
          <a className="button" href={href('/people')}>
            People and roles
          </a>
        )}
      </div>
      <p className="muted small">
        {isBarista
          ? 'Baristas design drinks, keep the shelf up to date and make the orders.'
          : 'Pick a drink from the menu and you’ll see when it’s ready.'}
      </p>
    </Page>
  );
}
