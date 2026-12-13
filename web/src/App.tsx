import { useEffect, useState } from 'react';
import { ApiError, get, say } from './lib/api';
import { MeContext, type MeInfo } from './lib/me';
import { go, href, useRoute } from './lib/router';
import type { Me } from './lib/types';
import { DrinkEditor } from './screens/DrinkEditor';
import { Drinks } from './screens/Drinks';
import { Make } from './screens/Make';
import { MenuScreen } from './screens/Menu';
import { MyOrders } from './screens/MyOrders';
import { OrderStatus } from './screens/OrderStatus';
import { People } from './screens/People';
import { Queue } from './screens/Queue';
import { ShelfScreen } from './screens/Shelf';
import { Start } from './screens/Start';
import { Icon, Notice } from './ui';

type Gate = { kind: 'loading' } | { kind: 'ok'; info: MeInfo } | { kind: 'not-listed' } | { kind: 'signed-out' } | { kind: 'error'; message: string };

export function App() {
  const [gate, setGate] = useState<Gate>({ kind: 'loading' });
  const route = useRoute();

  useEffect(() => {
    get<Me>('/api/me')
      .then((me) =>
        setGate({ kind: 'ok', info: { me, isBarista: me.roles.includes('barista'), isGuest: me.roles.includes('guest') } }),
      )
      .catch((err) => {
        if (err instanceof ApiError && err.status === 403) setGate({ kind: 'not-listed' });
        else if (err instanceof ApiError && err.status === 401) setGate({ kind: 'signed-out' });
        else setGate({ kind: 'error', message: say(err) });
      });
  }, []);

  if (gate.kind === 'loading') return <div className="center muted">Loading…</div>;
  if (gate.kind === 'not-listed')
    return (
      <Blocked title="You're signed in, but not on the list yet">
        Ask a barista in the house to add your email to the People list, then reload this page.
      </Blocked>
    );
  if (gate.kind === 'signed-out')
    return <Blocked title="You're not signed in">Reload the page to sign in again.</Blocked>;
  if (gate.kind === 'error') return <Blocked title="The coffee bar can't be reached">{gate.message}</Blocked>;

  const { info } = gate;
  return (
    <MeContext.Provider value={info}>
      <div className="app">
        <Screen route={route} info={info} />
        <Tabs route={route} info={info} />
      </div>
    </MeContext.Provider>
  );
}

function home(info: MeInfo) {
  return info.isGuest ? '/menu' : '/queue';
}

function Screen({ route, info }: { route: string[]; info: MeInfo }) {
  const [a, b, c] = route;
  const barista = info.isBarista;
  const guest = info.isGuest;

  // An empty address, or one this person can't use, goes to their first screen.
  useEffect(() => {
    if (!a) go(home(info));
  }, [a, info]);

  if (a === 'me') return <Start />;
  if (a === 'menu' && guest) return <MenuScreen />;
  if (a === 'orders' && b) return <OrderStatus orderId={b} />;
  if (a === 'orders' && guest) return <MyOrders />;
  if (a === 'queue' && barista) return <Queue />;
  if (a === 'make' && b && barista) return <Make orderId={b} />;
  if (a === 'drinks' && barista && b === 'new') return <DrinkEditor />;
  if (a === 'drinks' && barista && b && c === 'edit') return <DrinkEditor drinkId={b} />;
  if (a === 'drinks' && barista) return <Drinks />;
  if (a === 'shelf' && barista) return <ShelfScreen />;
  if (a === 'people' && barista) return <People />;
  if (!a) return null;
  return (
    <main className="page">
      <Notice kind="info">
        That screen isn't here. <a href={href(home(info))}>Go back</a>
      </Notice>
    </main>
  );
}

function Tabs({ route, info }: { route: string[]; info: MeInfo }) {
  const tabs: { path: string; label: string; icon: string; match: string[] }[] = [];
  if (info.isGuest) {
    tabs.push({ path: '/menu', label: 'Menu', icon: 'cup', match: ['menu'] });
    tabs.push({ path: '/orders', label: 'My orders', icon: 'receipt', match: info.isBarista ? ['orders'] : ['orders'] });
  }
  if (info.isBarista) {
    tabs.push({ path: '/queue', label: 'Queue', icon: 'list', match: ['queue', 'make'] });
    tabs.push({ path: '/drinks', label: 'Drinks', icon: 'book', match: ['drinks'] });
    tabs.push({ path: '/shelf', label: 'Shelf', icon: 'shelf', match: ['shelf'] });
  }
  tabs.push({ path: '/me', label: 'You', icon: 'person', match: ['me', 'people'] });
  return (
    <nav className="tabs" aria-label="Screens">
      {tabs.map((t) => (
        <a key={t.path} href={href(t.path)} className={t.match.includes(route[0]) ? 'on' : ''} aria-current={t.match.includes(route[0]) ? 'page' : undefined}>
          <Icon name={t.icon} />
          <span>{t.label}</span>
        </a>
      ))}
    </nav>
  );
}

function Blocked(props: { title: string; children: React.ReactNode }) {
  return (
    <main className="page blocked">
      <span className="kicker">Home coffee bar</span>
      <h1>{props.title}</h1>
      <p className="muted">{props.children}</p>
    </main>
  );
}
