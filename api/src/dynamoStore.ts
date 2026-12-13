// The Store on the single DynamoDB table (docs/data-model.md).
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  TransactWriteCommand,
  UpdateCommand,
  type QueryCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { keys } from './keys.js';
import type { OrderChange, ShelfChange, Store } from './store.js';
import type { ChoiceGroup, Drink, DrinkMeta, Ingredient, Order, Person, ShelfItem, Step } from './types.js';

/** The one call this store makes on the client, so tests can pass a stand-in. */
export interface DocClient {
  send(command: unknown): Promise<any>;
}

const KEY_ATTRS = ['PK', 'SK', 'GSI1PK', 'GSI1SK', 'GSI2PK', 'GSI2SK'];

function strip<T>(item: Record<string, unknown>): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(item)) if (!KEY_ATTRS.includes(k)) out[k] = v;
  return out as T;
}

function isConditionFailure(err: unknown): boolean {
  const e = err as { name?: string; CancellationReasons?: { Code?: string }[] };
  if (e?.name === 'ConditionalCheckFailedException') return true;
  // A transaction reports a failed condition as a cancellation with that reason.
  return e?.name === 'TransactionCanceledException' && !!e.CancellationReasons?.some((r) => r.Code === 'ConditionalCheckFailed');
}

export class DynamoStore implements Store {
  constructor(
    private readonly table: string,
    private readonly db: DocClient = DynamoDBDocumentClient.from(new DynamoDBClient({}), {
      marshallOptions: { removeUndefinedValues: true },
    }),
  ) {}

  private async query(input: Omit<QueryCommandInput, 'TableName'>, limit?: number) {
    const items: Record<string, unknown>[] = [];
    let start: Record<string, unknown> | undefined;
    do {
      const res = await this.db.send(
        new QueryCommand({ TableName: this.table, ...input, ExclusiveStartKey: start, Limit: limit }),
      );
      items.push(...((res.Items ?? []) as Record<string, unknown>[]));
      start = res.LastEvaluatedKey;
    } while (start && (limit === undefined || items.length < limit));
    return limit === undefined ? items : items.slice(0, limit);
  }

  async getPerson(email: string): Promise<Person | undefined> {
    const res = await this.db.send(new GetCommand({ TableName: this.table, Key: keys.person(email) }));
    if (!res.Item) return undefined;
    const p = strip<Person & { roles: Iterable<string> }>(res.Item);
    return { email: p.email, name: p.name, roles: [...(p.roles ?? [])] as Person['roles'] };
  }

  async hasPeople(): Promise<boolean> {
    const items = await this.query(
      { IndexName: 'GSI1', KeyConditionExpression: 'GSI1PK = :p', ExpressionAttributeValues: { ':p': 'PEOPLE' } },
      1,
    );
    return items.length > 0;
  }

  async listPeople(): Promise<Person[]> {
    const items = await this.query({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :p',
      ExpressionAttributeValues: { ':p': 'PEOPLE' },
    });
    return items.map((i) => {
      const p = strip<Person & { roles: Iterable<string> }>(i);
      return { email: p.email, name: p.name, roles: [...(p.roles ?? [])] as Person['roles'] };
    });
  }

  async putPerson(person: Person): Promise<void> {
    const email = person.email.toLowerCase();
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          ...keys.person(email),
          ...keys.peopleIndex(person.name),
          email,
          name: person.name,
          roles: new Set(person.roles),
          updatedAt: new Date().toISOString(),
        },
      }),
    );
  }

  async deletePerson(email: string): Promise<boolean> {
    return this.deleteIfThere(keys.person(email));
  }

  private async deleteIfThere(key: { PK: string; SK: string }): Promise<boolean> {
    try {
      await this.db.send(new DeleteCommand({ TableName: this.table, Key: key, ConditionExpression: 'attribute_exists(PK)' }));
      return true;
    } catch (err) {
      if (isConditionFailure(err)) return false;
      throw err;
    }
  }

  async listDrinks(): Promise<DrinkMeta[]> {
    const items = await this.query({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :d',
      ExpressionAttributeValues: { ':d': 'DRINKS' },
    });
    return items.filter((i) => i.SK === 'META').map((i) => ({ ...strip<DrinkMeta>(i), drinkId: String(i.PK).slice(6) }));
  }

  async getDrink(drinkId: string): Promise<Drink | undefined> {
    const items = await this.query({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': keys.drink(drinkId).PK },
    });
    const meta = items.find((i) => i.SK === 'META');
    if (!meta) return undefined;
    const by = (prefix: string) => items.filter((i) => String(i.SK).startsWith(prefix)).sort((a, b) => String(a.SK).localeCompare(String(b.SK)));
    return {
      ...strip<DrinkMeta>(meta),
      drinkId,
      ingredients: by('ING#').map((i) => strip<Ingredient>(i)),
      steps: by('STEP#').map((i) => strip<Step>(i)),
      choices: by('CHOICE#').map((i) => strip<ChoiceGroup>(i)),
    };
  }

  /** The SKs stored under a drink, for replacing or deleting it. */
  private async drinkRowKeys(drinkId: string): Promise<string[]> {
    const items = await this.query({
      KeyConditionExpression: 'PK = :pk',
      ExpressionAttributeValues: { ':pk': keys.drink(drinkId).PK },
      ProjectionExpression: 'SK',
    });
    return items.map((i) => String(i.SK));
  }

  async saveDrink(drink: Drink, mode: 'create' | 'replace'): Promise<boolean> {
    const { ingredients, steps, choices, ...meta } = drink;
    const pk = keys.drink(drink.drinkId).PK;
    const rows: Record<string, unknown>[] = [
      ...ingredients.map((i, n) => ({ ...keys.drinkIngredient(drink.drinkId, n + 1), ...i })),
      ...steps.map((s, n) => ({ ...keys.drinkStep(drink.drinkId, n + 1), ...s })),
      ...choices.map((c) => ({ ...keys.drinkChoice(drink.drinkId, c.group), ...c })),
    ];
    const keep = new Set(rows.map((r) => String(r.SK)));
    const stale = mode === 'replace' ? (await this.drinkRowKeys(drink.drinkId)).filter((sk) => sk !== 'META' && !keep.has(sk)) : [];

    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: this.table,
                Item: { ...keys.drink(drink.drinkId), ...keys.drinksIndex(meta.category, meta.name), ...meta, updatedAt: new Date().toISOString() },
                ConditionExpression: mode === 'create' ? 'attribute_not_exists(PK)' : 'attribute_exists(PK)',
              },
            },
            ...rows.map((Item) => ({ Put: { TableName: this.table, Item } })),
            ...stale.map((SK) => ({ Delete: { TableName: this.table, Key: { PK: pk, SK } } })),
          ],
        }),
      );
      return true;
    } catch (err) {
      if (isConditionFailure(err)) return false;
      throw err;
    }
  }

  async deleteDrink(drinkId: string): Promise<boolean> {
    const sks = await this.drinkRowKeys(drinkId);
    if (!sks.includes('META')) return false;
    const pk = keys.drink(drinkId).PK;
    try {
      await this.db.send(
        new TransactWriteCommand({
          TransactItems: sks.map((SK) => ({
            Delete: {
              TableName: this.table,
              Key: { PK: pk, SK },
              ...(SK === 'META' ? { ConditionExpression: 'attribute_exists(PK)' } : {}),
            },
          })),
        }),
      );
      return true;
    } catch (err) {
      if (isConditionFailure(err)) return false;
      throw err;
    }
  }

  async listShelf(): Promise<ShelfItem[]> {
    const items = await this.query({ KeyConditionExpression: 'PK = :s', ExpressionAttributeValues: { ':s': 'SHELF' } });
    return items.map((i) => ({ ...strip<ShelfItem>(i), itemId: String(i.SK).slice(5) }));
  }

  async createShelfItem(item: ShelfItem): Promise<boolean> {
    try {
      await this.db.send(
        new PutCommand({
          TableName: this.table,
          Item: { ...keys.shelfItem(item.itemId), ...item },
          ConditionExpression: 'attribute_not_exists(PK)',
        }),
      );
      return true;
    } catch (err) {
      if (isConditionFailure(err)) return false;
      throw err;
    }
  }

  async updateShelfItem(itemId: string, change: ShelfChange): Promise<ShelfItem | undefined> {
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};
    const sets = Object.entries(change)
      .filter(([, v]) => v !== undefined)
      .map(([k, v], n) => {
        names[`#s${n}`] = k;
        values[`:s${n}`] = v;
        return `#s${n} = :s${n}`;
      });
    try {
      const res = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: keys.shelfItem(itemId),
          UpdateExpression: `SET ${sets.join(', ')}`,
          ConditionExpression: 'attribute_exists(PK)',
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      );
      return { ...strip<ShelfItem>(res.Attributes), itemId };
    } catch (err) {
      if (isConditionFailure(err)) return undefined;
      throw err;
    }
  }

  async deleteShelfItem(itemId: string): Promise<boolean> {
    return this.deleteIfThere(keys.shelfItem(itemId));
  }

  async createOrder(order: Order): Promise<void> {
    await this.db.send(
      new PutCommand({
        TableName: this.table,
        Item: {
          ...keys.order(order.orderId),
          ...keys.queueIndex(order.createdAt, order.orderId),
          ...keys.ordersByPerson(order.placedBy, order.createdAt),
          ...order,
        },
        ConditionExpression: 'attribute_not_exists(PK)',
      }),
    );
  }

  async getOrder(orderId: string): Promise<Order | undefined> {
    const res = await this.db.send(new GetCommand({ TableName: this.table, Key: keys.order(orderId) }));
    return res.Item ? strip<Order>(res.Item) : undefined;
  }

  async listQueue(): Promise<Order[]> {
    const items = await this.query({
      IndexName: 'GSI1',
      KeyConditionExpression: 'GSI1PK = :q',
      ExpressionAttributeValues: { ':q': 'QUEUE' },
      ScanIndexForward: true,
    });
    return items.map((i) => strip<Order>(i));
  }

  async listOrdersBy(email: string, limit: number): Promise<Order[]> {
    const items = await this.query(
      {
        IndexName: 'GSI2',
        KeyConditionExpression: 'GSI2PK = :o',
        ExpressionAttributeValues: { ':o': keys.ordersByPerson(email, '').GSI2PK },
        ScanIndexForward: false,
      },
      limit,
    );
    return items.map((i) => strip<Order>(i));
  }

  async changeOrder(orderId: string, change: OrderChange): Promise<Order | undefined> {
    const names: Record<string, string> = { '#status': 'status', '#version': 'version' };
    const values: Record<string, unknown> = { ':one': 1 };
    const sets = ['#version = #version + :one'];
    Object.entries(change.set).forEach(([k, v], n) => {
      names[`#s${n}`] = k;
      values[`:s${n}`] = v;
      sets.push(`#s${n} = :s${n}`);
    });

    const froms = change.from.map((s, n) => {
      values[`:from${n}`] = s;
      return `:from${n}`;
    });
    const conditions = ['attribute_exists(PK)', `#status IN (${froms.join(', ')})`];
    if (change.claimedBy === 'nobody') conditions.push('attribute_not_exists(claimedBy)');
    else if (change.claimedBy !== undefined) {
      values[':me'] = change.claimedBy;
      conditions.push('claimedBy = :me');
    }

    let expr = `SET ${sets.join(', ')}`;
    if (change.leaveQueue) expr += ' REMOVE GSI1PK, GSI1SK';

    try {
      const res = await this.db.send(
        new UpdateCommand({
          TableName: this.table,
          Key: keys.order(orderId),
          UpdateExpression: expr,
          ConditionExpression: conditions.join(' AND '),
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: values,
          ReturnValues: 'ALL_NEW',
        }),
      );
      return strip<Order>(res.Attributes);
    } catch (err) {
      if (isConditionFailure(err)) return undefined;
      throw err;
    }
  }
}
