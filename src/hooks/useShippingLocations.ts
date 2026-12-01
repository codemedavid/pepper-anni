import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

export interface ShippingLocation {
    id: string;
    name: string;
    fee: number;
    is_active: boolean;
    order_index: number;
}

// Default shipping locations (fallback if database table doesn't exist)
const defaultLocations: ShippingLocation[] = [
    { id: 'LBC_METRO', name: 'LBC - Metro Manila', fee: 150, is_active: true, order_index: 1 },
    { id: 'LBC_PROVINCIAL', name: 'LBC - Provincial', fee: 200, is_active: true, order_index: 2 },
    { id: 'LALAMOVE', name: 'Lalamove (Metro Manila / Davao)', fee: 0, is_active: true, order_index: 3 },
];

// J&T Express options are always offered with free shipping (₱0), regardless of
// what is in the shipping_locations table. The names must contain "J&T" so
// Checkout lists them under the J&T Express courier.
export const JNT_FREE_SHIPPING_LOCATIONS: readonly ShippingLocation[] = [
    { id: 'NCR', name: 'J&T - NCR (Metro Manila)', fee: 0, is_active: true, order_index: 1 },
    { id: 'LBC_LUZON', name: 'J&T - Luzon (Provincial)', fee: 0, is_active: true, order_index: 2 },
    { id: 'LBC_VISMIN', name: 'J&T - Visayas & Mindanao', fee: 0, is_active: true, order_index: 3 },
];

const JNT_FREE_SHIPPING_IDS = new Set(JNT_FREE_SHIPPING_LOCATIONS.map(loc => loc.id));

/** Puts the free J&T options first, replacing any database row that shares their id. */
export const withJntFreeShipping = (locations: readonly ShippingLocation[]): ShippingLocation[] => [
    ...JNT_FREE_SHIPPING_LOCATIONS,
    ...locations.filter(loc => !JNT_FREE_SHIPPING_IDS.has(loc.id)),
];

export const useShippingLocations = () => {
    const [locations, setLocations] = useState<ShippingLocation[]>(() => withJntFreeShipping(defaultLocations));
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchLocations = async () => {
        try {
            setLoading(true);
            const { data, error: fetchError } = await supabase
                .from('shipping_locations')
                .select('*')
                .eq('is_active', true)
                .order('order_index', { ascending: true });

            if (fetchError) {
                console.warn('Shipping locations table not found, using defaults:', fetchError.message);
                setLocations(withJntFreeShipping(defaultLocations));
            } else if (data && data.length > 0) {
                setLocations(withJntFreeShipping(data));
            } else {
                setLocations(withJntFreeShipping(defaultLocations));
            }
        } catch (err) {
            console.error('Error fetching shipping locations:', err);
            setLocations(withJntFreeShipping(defaultLocations));
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchLocations();
    }, []);

    const getShippingFee = (locationId: string): number => {
        const location = locations.find(loc => loc.id === locationId);
        return location ? location.fee : 0;
    };

    return { locations, loading, error, getShippingFee, refetch: fetchLocations };
};

// Admin hook with CRUD operations
export const useShippingLocationsAdmin = () => {
    const [locations, setLocations] = useState<ShippingLocation[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    const fetchAllLocations = async () => {
        try {
            setLoading(true);
            const { data, error: fetchError } = await supabase
                .from('shipping_locations')
                .select('*')
                .order('order_index', { ascending: true });

            if (fetchError) {
                console.warn('Shipping locations table not found:', fetchError.message);
                setLocations([]);
                setError('Table not found. Please run the migration.');
            } else {
                setLocations(data || []);
                setError(null);
            }
        } catch (err) {
            console.error('Error fetching shipping locations:', err);
            setError(err instanceof Error ? err.message : 'Unknown error');
        } finally {
            setLoading(false);
        }
    };

    const updateLocation = async (id: string, updates: Partial<ShippingLocation>) => {
        const { error } = await supabase
            .from('shipping_locations')
            .update({ ...updates, updated_at: new Date().toISOString() })
            .eq('id', id);

        if (error) throw error;
        await fetchAllLocations();
    };

    const addLocation = async (location: Omit<ShippingLocation, 'order_index'> & { order_index?: number }) => {
        const { error } = await supabase
            .from('shipping_locations')
            .insert([{ ...location, order_index: location.order_index || locations.length + 1 }]);

        if (error) throw error;
        await fetchAllLocations();
    };

    const deleteLocation = async (id: string) => {
        const { error } = await supabase
            .from('shipping_locations')
            .delete()
            .eq('id', id);

        if (error) throw error;
        await fetchAllLocations();
    };

    useEffect(() => {
        fetchAllLocations();
    }, []);

    return { locations, loading, error, updateLocation, addLocation, deleteLocation, refetch: fetchAllLocations };
};
