import { useState, useEffect } from 'react';
import { supabase } from '../lib/supabase';

export const useCOAPageSetting = () => {
  const [coaPageEnabled, setCoaPageEnabled] = useState<boolean>(true);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetchCOAPageSetting();
    
    // Subscribe to changes in site_settings
    const channel = supabase
      .channel('coa-page-setting-changes')
      .on<{ value: string | boolean }>(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'site_settings',
          filter: `id=eq.coa_page_enabled`
        },
        (payload) => {
          // payload.new is {} on DELETE events, so check before reading.
          const value = payload.new && 'value' in payload.new ? payload.new.value : undefined;
          setCoaPageEnabled(value === 'true' || value === true);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, []);

  const fetchCOAPageSetting = async () => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('site_settings')
        .select('value')
        .eq('id', 'coa_page_enabled')
        .single();

      if (error && error.code !== 'PGRST116') {
        console.error('Error fetching COA page setting:', error);
        // Default to enabled if setting doesn't exist
        setCoaPageEnabled(true);
        return;
      }
      
      // Default to enabled if setting doesn't exist
      setCoaPageEnabled(data?.value === 'true' || data?.value === true || !data);
    } catch (error) {
      console.error('Error fetching COA page setting:', error);
      // Default to enabled on error
      setCoaPageEnabled(true);
    } finally {
      setLoading(false);
    }
  };

  return { coaPageEnabled, loading };
};

