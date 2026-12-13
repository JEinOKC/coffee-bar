import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { backend } from './harness';

async function guestOrders(b: ReturnType<typeof backend>) {
  await b.open('guest', '/menu');
  await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
  await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
  await screen.findByRole('heading', { name: 'Waiting for a barista' });
  cleanup();
}

describe('barista queue and make view', () => {
  it('claims an order, works through each step and marks it ready; the guest sees it', async () => {
    const b = backend({ mailer: true });
    await guestOrders(b);

    await b.open('barista', '/queue');
    const card = (await screen.findByText('For Guest One')).closest('li')!;
    await userEvent.click(within(card).getByRole('button', { name: 'Claim and make it' }));

    // The make view: what you need, then one step at a time (R12).
    expect(await screen.findByRole('heading', { name: 'Vanilla oat latte' })).toBeTruthy();
    const need = screen.getByRole('region', { name: 'You need' });
    expect(within(need).getByText('Espresso beans')).toBeTruthy();
    expect(within(need).getByText('18 g')).toBeTruthy();
    expect(screen.getByText('Step 1 of 3')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: 'Done, next step' }));
    await screen.findByText('Step 2 of 3');
    // Step 2 has a 30 second timer.
    expect(screen.getByText('0:30')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start timer' })).toBeTruthy();
    expect((await b.store.getOrder('id-001'))?.currentStep).toEqual({ item: 0, step: 1 });

    await userEvent.click(screen.getByRole('button', { name: 'Done, next step' }));
    await screen.findByText('Step 3 of 3');
    await userEvent.click(screen.getByRole('button', { name: 'Done, next step' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Mark ready for Guest One' }));
    expect(await screen.findByText('Ready for Guest One. Tap below once they have it.')).toBeTruthy();
    expect(b.mailer?.sent).toHaveLength(0); // the guest didn't ask for the email
    cleanup();

    await b.open('guest', '/orders/id-001');
    expect(await screen.findByRole('heading', { name: 'Ready' })).toBeTruthy();
    expect(screen.getByText('Barista One is making it')).toBeTruthy();
    cleanup();

    await b.open('barista', '/queue');
    await userEvent.click(await screen.findByRole('button', { name: /Ready \(1\)/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Picked up' }));
    await waitFor(async () => expect((await b.store.getOrder('id-001'))?.status).toBe('picked_up'));
  });

  it('can go back a step by unticking it', async () => {
    const b = backend();
    await guestOrders(b);
    await b.open('barista', '/queue');
    await userEvent.click(await screen.findByRole('button', { name: 'Claim and make it' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Done, next step' }));
    await screen.findByText('Step 2 of 3');
    await userEvent.click(screen.getByRole('checkbox', { name: 'Step 1 done' }));
    await screen.findByText('Step 1 of 3');
  });

  it('tells the second barista who already claimed it', async () => {
    const b = backend();
    await guestOrders(b);
    await b.open('barista', '/queue');
    await screen.findByRole('button', { name: 'Claim and make it' });
    // Another barista claims it from their phone first.
    await b.store.changeOrder('id-001', {
      from: ['ordered'],
      claimedBy: 'nobody',
      set: { status: 'claimed', claimedBy: 'barista2@example.com', claimedByName: 'Barista Two', claimedAt: new Date().toISOString() },
    });
    await userEvent.click(screen.getByRole('button', { name: 'Claim and make it' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Barista Two already claimed this order/);
  });

  it('shows who is making a claimed order and their step', async () => {
    const b = backend();
    await guestOrders(b);
    await b.store.changeOrder('id-001', {
      from: ['ordered'],
      claimedBy: 'nobody',
      set: { status: 'claimed', claimedBy: 'barista2@example.com', claimedByName: 'Barista Two', claimedAt: new Date().toISOString(), currentStep: { item: 0, step: 1 } },
    });
    await b.open('barista', '/queue');
    await userEvent.click(await screen.findByRole('button', { name: /Making \(1\)/ }));
    expect(screen.getByText('Barista Two is making it · Step 2 of 3')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Continue' })).toBeNull();
  });
});
