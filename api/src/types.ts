// Shapes of the items in the table, without their keys. docs/data-model.md
// describes the same items; keep the two in step.
import type { Level, MachineState, OrderStatus, Role } from './keys.js';

export interface Person {
  email: string;
  name: string;
  roles: Role[];
}

export type Category = 'hot' | 'iced' | 'espresso' | 'brewed' | 'no coffee';

export interface DrinkMeta {
  drinkId: string;
  name: string;
  description?: string;
  category: Category;
  glass?: string;
  photoKey?: string;
  /** Machines and tools the barista picked for the drink (shelf item IDs). */
  tools?: string[];
  /**
   * Every shelf item (ingredient or machine) the drink can't be made without.
   * Worked out when the drink is saved (handlers/drinks.ts): its tools, each
   * step's tool, and its non-optional ingredients that aren't a choice option.
   */
  needs: string[];
}

export interface Ingredient {
  itemId: string;
  amount?: number;
  units?: string;
  note?: string;
  optional?: boolean;
}

export interface Step {
  action: string;
  itemId?: string;
  amount?: number;
  units?: string;
  toolId?: string;
  timerSeconds?: number;
  temperature?: string;
}

export interface ChoiceOption {
  label: string;
  /** The shelf item this option uses; an option with none is always in stock. */
  itemId?: string;
}

export interface ChoiceGroup {
  group: string;
  options: ChoiceOption[];
  default?: string;
}

export interface Drink extends DrinkMeta {
  ingredients: Ingredient[];
  steps: Step[];
  choices: ChoiceGroup[];
}

export interface ShelfItem {
  itemId: string;
  name: string;
  kind: 'supply' | 'machine';
  group?: string;
  level?: Level;
  state?: MachineState;
  updatedAt?: string;
  /** The display name of the barista who last changed it (never an email). */
  updatedBy?: string;
}

export interface OrderItem {
  drinkId: string;
  drinkName: string;
  /** Chosen option label for each choice group, such as { milk: 'Oat' }. */
  choices: Record<string, string>;
  /** How many build steps the drink had when ordered, for progress checks. */
  stepCount: number;
}

export interface Order {
  orderId: string;
  placedBy: string;
  placedByName: string;
  forName: string;
  note?: string;
  items: OrderItem[];
  /** Whether the person who placed it wants the "drink is ready" email. */
  emailWhenReady?: boolean;
  status: OrderStatus;
  claimedBy?: string;
  claimedByName?: string;
  /** Where the claiming barista is: which drink in the order and which step of it. */
  currentStep?: { item: number; step: number };
  createdAt: string;
  claimedAt?: string;
  readyAt?: string;
  pickedUpAt?: string;
  cancelledAt?: string;
  version: number;
}
