// The Store on the single DynamoDB table (docs/data-model.md).
import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  type QueryCommandInput,
} from '@aws-sdk/lib-dynamodb';
import { keys } from './keys.js';
import type { OrderChange, Store } from './store.js';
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
  return (err as { name?: string })?.name === 'ConditionalCheckFailedException';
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

  async listShelf(): Promise<ShelfItem[]> {
    const items = await this.query({ KeyConditionExpression: 'PK = :s', ExpressionAttributeValues: { ':s': 'SHELF' } });
    return items.map((i) => ({ ...strip<ShelfItem>(i), itemId: String(i.SK).slice(5) }));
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
