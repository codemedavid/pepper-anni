import { describe, it, expect } from 'vitest';
import { JNT_FREE_SHIPPING_LOCATIONS, withJntFreeShipping, type ShippingLocation } from './useShippingLocations';

const promo: ShippingLocation = { id: 'FREE SHIPPING', name: 'FREE SHIPPING PROMO', fee: 1, is_active: true, order_index: 1 };

describe('withJntFreeShipping', () => {
    it('adds the three J&T options at ₱0 when the database has none', () => {
        const result = withJntFreeShipping([]);

        expect(result.map(l => l.id)).toEqual(['NCR', 'LBC_LUZON', 'LBC_VISMIN']);
        expect(result.every(l => l.fee === 0 && l.name.startsWith('J&T'))).toBe(true);
    });

    it('keeps other database locations after the J&T options', () => {
        const result = withJntFreeShipping([promo]);

        expect(result).toHaveLength(JNT_FREE_SHIPPING_LOCATIONS.length + 1);
        expect(result[result.length - 1]).toEqual(promo);
    });

    it('overrides a paid database row with the same id so J&T stays free', () => {
        const paidNcr: ShippingLocation = { id: 'NCR', name: 'J&T - NCR', fee: 95, is_active: true, order_index: 1 };

        const result = withJntFreeShipping([paidNcr]);

        expect(result.filter(l => l.id === 'NCR')).toEqual([JNT_FREE_SHIPPING_LOCATIONS[0]]);
    });

    it('does not mutate the input array', () => {
        const input = [promo];

        withJntFreeShipping(input);

        expect(input).toEqual([promo]);
    });
});
