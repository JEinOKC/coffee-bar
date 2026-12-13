import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {import.meta.env.DEV && <DevSwitch />}
  </StrictMode>,
);

/** Local only (npm run dev): switch who you are on the memory-store API. Not in the built site. */
function DevSwitch() {
  const people = ['guest', 'barista', 'both', 'barista2', 'stranger'];
  return (
    <details className="dev-switch">
      <summary>Dev: switch person</summary>
      {people.map((p) => (
        <a key={p} href={`/__dev/as/${p}`}>
          {p}
        </a>
      ))}
    </details>
  );
}
