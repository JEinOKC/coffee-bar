// Every API route and the role it needs. docs/api.md is generated from the same
// list by hand; keep the two in step.
import type { Role } from './keys.js';

export type Access =
  | Role // the caller must hold this role
  | 'signed-in' // any email in the People list
  | 'order-owner-or-barista'
  | 'claiming-barista';

export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  path: string;
  access: Access;
  requirement?: string;
  summary: string;
}

export const routes: Route[] = [
  { method: 'GET', path: '/api/me', access: 'signed-in', summary: 'Who is signed in and their roles' },

  { method: 'GET', path: '/api/menu', access: 'guest', requirement: 'R7, R8', summary: 'Drinks that can be made now, grouped by category, with in-stock choices' },
  { method: 'GET', path: '/api/drinks/{drinkId}', access: 'signed-in', requirement: 'R7', summary: 'One drink; steps included only for baristas' },

  { method: 'GET', path: '/api/drinks', access: 'barista', requirement: 'R1', summary: 'Every drink, makeable or not, with why not' },
  { method: 'POST', path: '/api/drinks', access: 'barista', requirement: 'R1, R2', summary: 'Create a drink with ingredients, tools, glass and steps' },
  { method: 'PUT', path: '/api/drinks/{drinkId}', access: 'barista', requirement: 'R1, R2', summary: 'Replace a drink and its ingredients, steps and choices' },
  { method: 'POST', path: '/api/drinks/{drinkId}/copy', access: 'barista', requirement: 'R3', summary: 'Copy a drink to start a variation' },
  { method: 'DELETE', path: '/api/drinks/{drinkId}', access: 'barista', summary: 'Delete a drink' },
  { method: 'POST', path: '/api/photos', access: 'barista', requirement: 'R1', summary: 'Get a short-lived upload URL for a drink photo' },

  { method: 'GET', path: '/api/shelf', access: 'barista', requirement: 'R4, R16', summary: 'Supplies and machines with levels; low and out flagged' },
  { method: 'POST', path: '/api/shelf', access: 'barista', requirement: 'R4', summary: 'Add a supply or machine' },
  { method: 'PATCH', path: '/api/shelf/{itemId}', access: 'barista', requirement: 'R4', summary: 'Set a level or machine state, or rename' },
  { method: 'DELETE', path: '/api/shelf/{itemId}', access: 'barista', summary: 'Remove a shelf item no drink uses' },
  { method: 'GET', path: '/api/shopping-list', access: 'barista', requirement: 'R6', summary: 'What to buy to unlock more drinks (later release)' },

  { method: 'POST', path: '/api/orders', access: 'guest', requirement: 'R9', summary: 'Place an order: drinks, choices, note, and who it is for' },
  { method: 'GET', path: '/api/orders/mine', access: 'guest', requirement: 'R14, R15', summary: 'My recent orders and their status' },
  { method: 'GET', path: '/api/orders/{orderId}', access: 'order-owner-or-barista', requirement: 'R14', summary: 'One order and its status' },
  { method: 'POST', path: '/api/orders/{orderId}/cancel', access: 'order-owner-or-barista', summary: 'Cancel an order nobody has claimed yet' },
  { method: 'POST', path: '/api/orders/{orderId}/reorder', access: 'guest', requirement: 'R15', summary: 'Order the same again (later release)' },

  { method: 'GET', path: '/api/queue', access: 'barista', requirement: 'R10', summary: 'Open orders, oldest first; polled every 2 s with ETag' },
  { method: 'POST', path: '/api/orders/{orderId}/claim', access: 'barista', requirement: 'R11', summary: 'Claim an order; only the first claim wins' },
  { method: 'POST', path: '/api/orders/{orderId}/step', access: 'claiming-barista', requirement: 'R12', summary: 'Record which step of which drink the barista is on' },
  { method: 'POST', path: '/api/orders/{orderId}/ready', access: 'claiming-barista', requirement: 'R13', summary: 'Mark ready; sends the optional ready email' },
  { method: 'POST', path: '/api/orders/{orderId}/picked-up', access: 'claiming-barista', requirement: 'R13', summary: 'Mark picked up; leaves the queue' },

  { method: 'GET', path: '/api/people', access: 'barista', summary: 'The People list' },
  { method: 'PUT', path: '/api/people/{email}', access: 'barista', summary: 'Add a person or change their name and roles' },
  { method: 'DELETE', path: '/api/people/{email}', access: 'barista', summary: 'Remove a person (never the last barista)' },
];
