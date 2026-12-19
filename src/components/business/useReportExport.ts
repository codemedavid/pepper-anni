// Runs an Excel export from FRESH server data (never from what happens to be on screen), applying the
// current period and filters. Also refreshes the dashboard so the screen matches the file.
import { useState } from 'react';
import { errorText, fetchAllOrders, fetchCatalog } from '../../lib/business/businessApi';
import type { PlanningSettings } from '../../lib/business/inventoryPlanning';
import { buildReport, contextFrom, type ReportKind } from '../../lib/business/reportSpecs';
import { useBusinessData } from './BusinessDataContext';

export interface ExportState {
  busy: ReportKind | null;
  error: string | null;
  lastFile: string | null;
}

export function useReportExport(planning?: Partial<PlanningSettings>) {
  const { selection, filters, filterSummary, reload } = useBusinessData();
  const [state, setState] = useState<ExportState>({ busy: null, error: null, lastFile: null });

  const run = async (kind: ReportKind) => {
    setState({ busy: kind, error: null, lastFile: null });
    try {
      const [catalog, orders] = await Promise.all([fetchCatalog(), fetchAllOrders()]);
      const ctx = contextFrom({ ...catalog, orders, selection, filters, filterSummary, planning, now: new Date() });
      const report = buildReport(kind, ctx);
      const { downloadReport } = await import('../../lib/business/excelExport');
      await downloadReport(report);
      setState({ busy: null, error: null, lastFile: report.fileName });
      void reload();
    } catch (e) {
      setState({ busy: null, error: `Export failed: ${errorText(e)}`, lastFile: null });
    }
  };

  return { ...state, run };
}
