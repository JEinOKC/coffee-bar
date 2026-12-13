// Single-table key builders. The layout is described in docs/data-model.md;
// keep the two in step.

export const pad = (n: number, width = 3) => String(n).padStart(width, '0');

export const keys = {
  person: (email: string) => ({ PK: `PERSON#${email.toLowerCase()}`, SK: 'PROFILE' }),
  peopleIndex: (displayName: string) => ({ GSI1PK: 'PEOPLE', GSI1SK: displayName.toLowerCase() }),

  drink: (drinkId: string) => ({ PK: `DRINK#${drinkId}`, SK: 'META' }),
  drinkIngredient: (drinkId: string, n: number) => ({ PK: `DRINK#${drinkId}`, SK: `ING#${pad(n)}` }),
  drinkStep: (drinkId: string, n: number) => ({ PK: `DRINK#${drinkId}`, SK: `STEP#${pad(n)}` }),
  drinkChoice: (drinkId: string, group: string) => ({ PK: `DRINK#${drinkId}`, SK: `CHOICE#${group}` }),
  drinksIndex: (category: string, name: string) => ({ GSI1PK: 'DRINKS', GSI1SK: `${category}#${name.toLowerCase()}` }),

  shelfItem: (itemId: string) => ({ PK: 'SHELF', SK: `ITEM#${itemId}` }),

  order: (orderId: string) => ({ PK: `ORDER#${orderId}`, SK: 'META' }),
  // Sparse: only orders still in the queue (ordered, claimed, ready) carry these.
  queueIndex: (createdAt: string, orderId: string) => ({ GSI1PK: 'QUEUE', GSI1SK: `${createdAt}#${orderId}` }),
  ordersByPerson: (email: string, createdAt: string) => ({
    GSI2PK: `ORDERS#${email.toLowerCase()}`,
    GSI2SK: createdAt,
  }),
};

export type Level = 'just_refilled' | 'plenty' | 'low' | 'out';
export type MachineState = 'working' | 'out';
export type OrderStatus = 'ordered' | 'claimed' | 'ready' | 'picked_up' | 'cancelled';
export type Role = 'barista' | 'guest';
