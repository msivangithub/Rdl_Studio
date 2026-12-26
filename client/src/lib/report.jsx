// What every section of a report needs: report id, current filters, and (CSV mode) local rows.
import { createContext, useContext } from 'react';

export const ReportContext = createContext({ report: '', params: {}, key: '', local: null, localSection: null });
export const useReport = () => useContext(ReportContext);
