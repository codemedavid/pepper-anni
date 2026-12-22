// Inventory Management (Modules 8 + 13): bulk stock editor, demand planning and activity log.
import { useAdminTab } from '../admin/useAdminRoute';
import { useCallback, useState } from 'react';
import { InventoryEditor } from './InventoryEditor';
import { InventoryLog } from './InventoryLog';
import { InventoryPlanning } from './InventoryPlanning';
import { Panel, Segmented } from './ui';

type Tab = 'editor' | 'planning' | 'log';

const TITLES: Record<Tab, { title: string; subtitle: string }> = {
  editor: { title: 'Stock editor', subtitle: 'Edit several items, then save them together. Changes go live on the storefront immediately.' },
  planning: { title: 'Restock planning', subtitle: 'Estimated demand, days of stock and suggested restock quantities.' },
  log: { title: 'Activity log', subtitle: 'Every stock change saved here, with previous and new quantities.' },
};

type Props = { onDirtyChange: (dirty: boolean) => void };

export function InventoryManagement({ onDirtyChange }: Props) {
  const [tab, setTab] = useAdminTab<Tab>(['editor', 'planning', 'log']);
  const [isDirty, setDirty] = useState(false);

  const handleDirty = useCallback(
    (dirty: boolean) => {
      setDirty(dirty);
      onDirtyChange(dirty);
    },
    [onDirtyChange],
  );

  const handleTab = (next: Tab) => {
    if (next === tab) return;
    if (isDirty && !window.confirm('You have unsaved stock changes. Leave the editor and discard them?')) return;
    handleDirty(false);
    setTab(next);
  };

  return (
    <Panel
      title={TITLES[tab].title}
      subtitle={TITLES[tab].subtitle}
      actions={
        <Segmented<Tab>
          ariaLabel="Inventory section"
          value={tab}
          onChange={handleTab}
          options={[{ value: 'editor', label: 'Stock editor' }, { value: 'planning', label: 'Planning' }, { value: 'log', label: 'Activity log' }]}
        />
      }
    >
      {tab === 'editor' && <InventoryEditor onDirtyChange={handleDirty} />}
      {tab === 'planning' && <InventoryPlanning />}
      {tab === 'log' && <InventoryLog />}
    </Panel>
  );
}

export default InventoryManagement;
