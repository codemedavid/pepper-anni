import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import PackagingManager from './PackagingManager';
import { complete, defaults, pair, quote, readSettings, saveSettings } from '../lib/packaging';

const products = [
  {
    id: 'a',
    name: 'Serum',
    variations: [
      { id: 'x', name: 'Complete Set' },
      { id: 'y', name: 'Vial and Bacwater Only' },
    ],
  },
  { id: 'b', name: 'Ampoule' },
];
const click = (text: string) => fireEvent.click(screen.getByText(text));
const change = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const renderApp = () => render(<MemoryRouter><PackagingManager products={products} /></MemoryRouter>);
const estimate = (pairs: number, sets: number, region = 0) =>
  quote(
    defaults,
    [
      { type: pair, quantity: pairs },
      { type: complete, quantity: sets },
    ],
    region,
  );
afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('Physical packing examples', () => {
  it('uses the smallest suitable package for the whole order', () => {
    expect(estimate(5, 0).name).toBe('Small pouch');
    expect(estimate(6, 0).name).toBe('Medium pouch');
    expect(estimate(0, 1)).toEqual({ name: 'Medium pouch', fee: 95 });
    expect(estimate(5, 1)).toEqual({ name: 'Medium pouch', fee: 95 });
    expect(estimate(6, 1).reason).toContain('Manual quote');
    expect(estimate(0, 10)).toEqual({ name: 'Standard box', fee: 205 });
    expect(estimate(0, 11).reason).toContain('Manual quote');
    expect(estimate(0, 10, 2).reason).toContain('Visayas');
  });

  it('respects floors, explicit package choices and free shipping', () => {
    const item = { type: pair, quantity: 1, minimum: 'Large pouch' };
    expect(quote(defaults, [item], 0).name).toBe('Large pouch');
    expect(quote(defaults, [item], 0, 'box').reason).toContain('Manual');
    expect(quote(defaults, [{ type: complete, quantity: 1 }], 0, 'box').fee).toBe(205);
    const settings = structuredClone(defaults);
    settings.rates[0].fees[0] = 0;
    expect(quote(settings, [{ type: pair, quantity: 1 }], 0).fee).toBe(0);
    settings.rates[0].fits = [{ [complete]: 1 }];
    expect(quote(settings, [{ type: complete, quantity: 1 }], 0).fee).toBe(95);
  });

  it('converts both old price formats without deleting the original', () => {
    for (const rates of [
      [[5, 80, 115, 120, 130]],
      [{ name: 'Small', kind: 'pouch', limit: 5, fees: [80, 115, 120, 130] }],
    ]) {
      localStorage.clear();
      const old = JSON.stringify({ rates, points: { Vial: 1 }, assignments: { a: 2, b: 'Vial' } });
      localStorage.setItem('pepperanni.packaging.v1', old);
      const s = readSettings();
      expect(s.assignments.b).toBe('Vial');
      expect(quote(s, [{ type: s.assignments.a, quantity: 2 }], 1).fee).toBe(115);
      expect(quote(s, [{ type: s.assignments.a, quantity: 3 }], 1).reason).toContain('Manual');
      saveSettings(s);
      expect(readSettings()).toEqual(s);
      expect(localStorage.getItem('pepperanni.packaging.v1')).toBe(old);
    }
  });

  it('matches options in one click, preserves overrides and reloads', () => {
    renderApp();
    expect(screen.queryByText(/points/i)).not.toBeInTheDocument();
    click('Products');
    click('Assign matching options');
    change('Serum · Complete Set minimum', 'Standard box');
    click('Save all changes');
    cleanup();
    renderApp();
    click('Products');
    expect(screen.getByLabelText('Serum · Complete Set packaging')).toHaveValue(complete);
    expect(screen.getByLabelText('Serum · Vial and Bacwater Only packaging')).toHaveValue(pair);
    fireEvent.click(screen.getByLabelText('Test Serum · Complete Set'));
    expect(screen.getByText('₱205')).toBeInTheDocument();
  });

  it('adds packing types, custom boxes, capacity, fees and filtered bulk assignments', () => {
    renderApp();
    click('Packing types');
    change('Preset name', 'Travel kit');
    click('Add preset');
    click('What fits');
    change('Size name', 'Jumbo');
    click('Add box');
    change('Jumbo box option 1 Travel kit', '3');
    click('J&T rates');
    change('Jumbo box NCR', '290');
    click('Products');
    change('Find products', 'Ampoule');
    click('Select all 1');
    change('Bulk packaging', 'Travel kit');
    click('Apply to 1');
    click('Save all changes');
    expect(readSettings().assignments).toEqual({ b: 'Travel kit' });
    fireEvent.click(screen.getByLabelText('Test Ampoule'));
    expect(screen.getByText('₱290')).toBeInTheDocument();
  });

  it('tests quantities immediately and persists mixed capacity edits', () => {
    renderApp();
    click('10 sets');
    expect(screen.getByText('₱205')).toBeInTheDocument();
    click('1 set + 5 pairs');
    expect(screen.getByText('₱95')).toBeInTheDocument();
    change('Medium pouch option 2 ' + pair, '4');
    expect(screen.getByText(/Manual quote needed/)).toBeInTheDocument();
    click('Save all changes');
    expect(readSettings().rates[1].fits[1][pair]).toBe(4);
  });
});
