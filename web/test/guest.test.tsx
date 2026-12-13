import { cleanup, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { backend } from './harness';

describe('guest menu and ordering', () => {
  it('shows only drinks that can be made now, and only in-stock choices', async () => {
    const b = backend();
    await b.open('guest', '/menu');
    const list = await screen.findByRole('list', { name: 'Drinks' });
    expect(within(list).getByText('Vanilla oat latte')).toBeTruthy();
    // The drip maker is out, so drip coffee is off the menu (R7).
    expect(within(list).queryByText('Drip coffee')).toBeNull();

    await userEvent.click(within(list).getByRole('button', { name: /Vanilla oat latte/ }));
    const milk = screen.getByRole('group', { name: 'Milk' });
    // Whole milk is out, so only oat is offered, and it is picked for you (R8).
    expect(within(milk).queryByRole('button', { name: 'Whole' })).toBeNull();
    expect(within(milk).getByRole('button', { name: 'Oat' }).getAttribute('aria-pressed')).toBe('true');
    const syrup = screen.getByRole('group', { name: 'Syrup' });
    expect(within(syrup).getByRole('button', { name: 'Vanilla' })).toBeTruthy();
  });

  it('places an order with choices, a name and a note, then shows its status', async () => {
    const b = backend();
    await b.open('guest', '/menu');
    await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
    await userEvent.click(within(screen.getByRole('group', { name: 'Syrup' })).getByRole('button', { name: 'Vanilla' }));
    const forName = screen.getByLabelText('For') as HTMLInputElement;
    expect(forName.value).toBe('Guest One');
    await userEvent.clear(forName);
    await userEvent.type(forName, 'Grandpa');
    await userEvent.type(screen.getByLabelText('Note'), 'Extra hot');
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));

    expect(await screen.findByRole('heading', { name: 'Waiting for a barista' })).toBeTruthy();
    expect(screen.getByText('Order for Grandpa')).toBeTruthy();
    expect(screen.getByText(/oat milk, vanilla/)).toBeTruthy();
    const saved = await b.store.getOrder('id-001');
    expect(saved?.items[0].choices).toEqual({ milk: 'Oat', syrup: 'Vanilla' });
    expect(saved?.note).toBe('Extra hot');
    expect(saved?.forName).toBe('Grandpa');
  });

  it('offers the ready email only when the house has it set up', async () => {
    const off = backend();
    await off.open('guest', '/menu');
    await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
    expect(screen.queryByLabelText('Email me when it’s ready')).toBeNull();
    cleanup();

    const on = backend({ mailer: true });
    await on.open('guest', '/menu');
    await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
    await userEvent.click(screen.getByLabelText('Email me when it’s ready'));
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await screen.findByText('We’ll email you when it’s ready.');
    expect((await on.store.getOrder('id-001'))?.emailWhenReady).toBe(true);
  });

  it('says what ran out when the shelf changed after the menu loaded', async () => {
    const b = backend();
    await b.open('guest', '/menu');
    await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
    await b.store.updateShelfItem('oat', { level: 'out' });
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/just ran out: Oat milk/);
  });

  it('lets the guest cancel an order nobody has claimed, and order it again', async () => {
    const b = backend();
    await b.open('guest', '/menu');
    await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel this order' }));
    expect(await screen.findByRole('heading', { name: 'Cancelled' })).toBeTruthy();
    await userEvent.click(screen.getByRole('button', { name: 'Order the same again' }));
    expect(await screen.findByRole('heading', { name: 'Waiting for a barista' })).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#/orders/id-002'));
  });

  it('lists my orders', async () => {
    const b = backend();
    await b.open('guest', '/menu');
    await userEvent.click(await screen.findByRole('button', { name: /Vanilla oat latte/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Place order' }));
    await screen.findByRole('heading', { name: 'Waiting for a barista' });
    cleanup();
    await b.open('guest', '/orders');
    const link = await screen.findByRole('link', { name: /Vanilla oat latte/ });
    expect(link.getAttribute('href')).toBe('#/orders/id-001');
  });
});

describe('who can get in', () => {
  it('tells someone not on the People list to ask a barista', async () => {
    const b = backend();
    await b.open('stranger', '/menu');
    expect(await screen.findByRole('heading', { name: /not on the list yet/ })).toBeTruthy();
  });

  it('shows each person only the tabs for their roles', async () => {
    const b = backend();
    await b.open('guest', '/menu');
    const nav = await screen.findByRole('navigation');
    expect(within(nav).getByText('Menu')).toBeTruthy();
    expect(within(nav).queryByText('Queue')).toBeNull();
    cleanup();
    await b.open('barista', '/');
    const nav2 = await screen.findByRole('navigation');
    expect(within(nav2).queryByText('Menu')).toBeNull();
    expect(within(nav2).getByText('Shelf')).toBeTruthy();
    await waitFor(() => expect(window.location.hash).toBe('#/queue'));
  });
});
