// The "drink is ready" email (R13, R14). The handler only sees the Mailer
// interface; SesMailer sends through Amazon SES, and tests pass a stand-in that
// records messages and sends nothing.
import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';
import type { Order } from './types.js';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

export interface Mailer {
  send(email: Email): Promise<void>;
}

/** The ready email for an order, sent to whoever placed it. */
export function readyEmail(order: Order): Email {
  const drinks = order.items.map((i) => i.drinkName);
  const what = drinks.length === 1 ? drinks[0] : `${drinks.length} drinks`;
  const forWhom = order.forName === order.placedByName ? 'Your' : `${order.forName}'s`;
  const by = order.claimedByName ? ` ${order.claimedByName} made it.` : '';
  return {
    to: order.placedBy,
    subject: `${forWhom} ${what} ${drinks.length === 1 ? 'is' : 'are'} ready`,
    text: [
      `${forWhom} order is ready to pick up: ${drinks.join(', ')}.${by}`,
      '',
      'You asked for this email when you ordered. Untick the box next time to skip it.',
    ].join('\n'),
  };
}

/** Sends through SES v2 from a verified address (READY_EMAIL_FROM). */
export class SesMailer implements Mailer {
  constructor(
    private readonly from: string,
    private readonly ses: { send(command: unknown): Promise<unknown> } = new SESv2Client({}),
  ) {}

  async send(email: Email): Promise<void> {
    await this.ses.send(
      new SendEmailCommand({
        FromEmailAddress: this.from,
        Destination: { ToAddresses: [email.to] },
        Content: {
          Simple: {
            Subject: { Data: email.subject, Charset: 'UTF-8' },
            Body: { Text: { Data: email.text, Charset: 'UTF-8' } },
          },
        },
      }),
    );
  }
}
