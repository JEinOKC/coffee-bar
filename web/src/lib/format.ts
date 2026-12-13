import type { Category, Level, OrderStatus, OrderView, Step } from './types';

export const categoryLabel: Record<Category, string> = {
  hot: 'Hot',
  iced: 'Iced',
  espresso: 'Espresso',
  brewed: 'Brewed',
  'no coffee': 'No coffee',
};

export const levelLabel: Record<Level, string> = {
  just_refilled: 'Just refilled',
  plenty: 'Plenty',
  low: 'Low',
  out: 'Out',
};

export const statusLabel: Record<OrderStatus, string> = {
  ordered: 'Waiting for a barista',
  claimed: 'Being made',
  ready: 'Ready',
  picked_up: 'Picked up',
  cancelled: 'Cancelled',
};

export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "2 min ago", "just now", "1 h ago". */
export function ago(iso: string | undefined, now = Date.now()): string {
  if (!iso) return '';
  const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(iso).toLocaleDateString();
}

export const clockTime = (iso: string | undefined) =>
  iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '';

/** "oat milk, vanilla" from { milk: 'Oat', syrup: 'Vanilla' }; "None" options are left out. */
export function choicesText(choices: Record<string, string>): string {
  return Object.entries(choices)
    .filter(([, v]) => v && v.toLowerCase() !== 'none')
    .map(([g, v]) => (g === 'milk' ? `${v.toLowerCase()} milk` : v.toLowerCase()))
    .join(', ');
}

export function orderTitle(o: Pick<OrderView, 'items'>): string {
  if (o.items.length === 1) return o.items[0].drinkName;
  return `${o.items.length} drinks`;
}

export const amountText = (amount?: number, units?: string) =>
  amount === undefined ? '' : units ? `${amount} ${units}` : String(amount);

/** The step's action plus its details: "Steam the milk · Oat milk 180 ml · 65 °C". */
export function stepDetails(s: Step, nameOf: (id: string) => string): string[] {
  const out: string[] = [];
  if (s.itemId) out.push([nameOf(s.itemId), amountText(s.amount, s.units)].filter(Boolean).join(' '));
  else if (s.amount !== undefined) out.push(amountText(s.amount, s.units));
  if (s.toolId) out.push(nameOf(s.toolId));
  if (s.temperature) out.push(s.temperature);
  return out;
}

export const minSec = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
