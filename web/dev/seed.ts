// A made-up household for local work (npm run dev). Every name and address is
// a placeholder; the real People list lives in DynamoDB.
import { needsOf } from '../../api/src/handlers/drinks';
import type { Drink, Person, ShelfItem } from '../../api/src/types';

export const devPeople: Record<string, Person> = {
  guest: { email: 'guest@example.com', name: 'Alex', roles: ['guest'] },
  barista: { email: 'barista@example.com', name: 'Sam', roles: ['barista'] },
  both: { email: 'both@example.com', name: 'Riley', roles: ['barista', 'guest'] },
  barista2: { email: 'barista2@example.com', name: 'Jordan', roles: ['barista', 'guest'] },
};

export const devShelf: ShelfItem[] = [
  { itemId: 'espresso-machine', name: 'Espresso machine', kind: 'machine', group: 'Equipment', state: 'working' },
  { itemId: 'pour-over', name: 'Pour-over cone', kind: 'machine', group: 'Equipment', state: 'working' },
  { itemId: 'drip-maker', name: 'Drip coffee maker', kind: 'machine', group: 'Equipment', state: 'out' },
  { itemId: 'grinder', name: 'Grinder', kind: 'machine', group: 'Equipment', state: 'working' },
  { itemId: 'beans', name: 'Espresso beans', kind: 'supply', group: 'Coffee', level: 'plenty' },
  { itemId: 'filter-beans', name: 'Filter beans', kind: 'supply', group: 'Coffee', level: 'low' },
  { itemId: 'oat', name: 'Oat milk', kind: 'supply', group: 'Milk', level: 'just_refilled' },
  { itemId: 'whole', name: 'Whole milk', kind: 'supply', group: 'Milk', level: 'plenty' },
  { itemId: 'vanilla', name: 'Vanilla syrup', kind: 'supply', group: 'Syrup', level: 'low' },
  { itemId: 'caramel', name: 'Caramel syrup', kind: 'supply', group: 'Syrup', level: 'out' },
  { itemId: 'cocoa', name: 'Cocoa powder', kind: 'supply', group: 'Other', level: 'plenty' },
  { itemId: 'ice', name: 'Ice', kind: 'supply', group: 'Other', level: 'plenty' },
];

const milk = { group: 'milk', default: 'Whole', options: [{ label: 'Whole', itemId: 'whole' }, { label: 'Oat', itemId: 'oat' }] };
const syrup = {
  group: 'syrup',
  default: 'None',
  options: [{ label: 'None' }, { label: 'Vanilla', itemId: 'vanilla' }, { label: 'Caramel', itemId: 'caramel' }],
};

const drink = (d: Omit<Drink, 'needs'>): Drink => ({ ...d, needs: needsOf(d) });

export const devDrinks: Drink[] = [
  drink({
    drinkId: 'latte',
    name: 'Vanilla oat latte',
    description: 'Double shot, steamed milk, a little vanilla',
    category: 'espresso',
    glass: 'Mug',
    tools: ['espresso-machine', 'grinder'],
    ingredients: [
      { itemId: 'beans', amount: 18, units: 'g' },
      { itemId: 'oat', amount: 180, units: 'ml' },
      { itemId: 'vanilla', amount: 15, units: 'ml', optional: true },
    ],
    steps: [
      { action: 'Grind the beans fine and tamp them level.', itemId: 'beans', amount: 18, units: 'g', toolId: 'grinder' },
      { action: 'Pull a double shot into the cup. Stop at about 30 seconds.', toolId: 'espresso-machine', timerSeconds: 30 },
      { action: 'Stir the syrup into the shot.' },
      { action: 'Steam the milk until it is glossy and hot to the touch.', amount: 180, units: 'ml', temperature: '65 °C' },
      { action: 'Pour the milk over the shot and serve.' },
    ],
    choices: [{ ...milk, default: 'Oat' }, { ...syrup, default: 'Vanilla' }],
  }),
  drink({
    drinkId: 'iced-americano',
    name: 'Iced americano',
    category: 'iced',
    glass: 'Tall glass',
    tools: ['espresso-machine', 'grinder'],
    ingredients: [
      { itemId: 'beans', amount: 18, units: 'g' },
      { itemId: 'ice', amount: 1, units: 'glass' },
    ],
    steps: [
      { action: 'Fill the glass with ice and add cold water to two thirds.', itemId: 'ice' },
      { action: 'Pull a double shot straight over the ice.', toolId: 'espresso-machine', timerSeconds: 30 },
    ],
    choices: [syrup],
  }),
  drink({
    drinkId: 'pour-over',
    name: 'Pour-over',
    description: 'One clean cup, brewed slowly',
    category: 'brewed',
    glass: 'Mug',
    tools: ['pour-over', 'grinder'],
    ingredients: [{ itemId: 'filter-beans', amount: 20, units: 'g' }],
    steps: [
      { action: 'Grind the beans medium-coarse.', itemId: 'filter-beans', amount: 20, units: 'g', toolId: 'grinder' },
      { action: 'Pour just enough water to wet the grounds and let them bloom.', amount: 50, units: 'ml', timerSeconds: 40 },
      { action: 'Pour the rest of the water in slow circles.', amount: 270, units: 'ml', timerSeconds: 120 },
    ],
    choices: [],
  }),
  drink({
    drinkId: 'drip',
    name: 'Drip coffee',
    category: 'brewed',
    tools: ['drip-maker'],
    ingredients: [{ itemId: 'filter-beans', amount: 60, units: 'g' }],
    steps: [{ action: 'Brew a full pot.', toolId: 'drip-maker' }],
    choices: [milk],
  }),
  drink({
    drinkId: 'hot-chocolate',
    name: 'Hot chocolate',
    category: 'no coffee',
    glass: 'Mug',
    ingredients: [
      { itemId: 'cocoa', amount: 2, units: 'tbsp' },
      { itemId: 'whole', amount: 240, units: 'ml' },
    ],
    steps: [
      { action: 'Warm the milk without letting it boil.', itemId: 'whole', amount: 240, units: 'ml' },
      { action: 'Whisk in the cocoa until smooth.', itemId: 'cocoa' },
    ],
    choices: [],
  }),
];
