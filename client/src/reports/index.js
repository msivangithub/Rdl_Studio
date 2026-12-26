// Report registry (client). Add a report: build a component in this folder and list it here with the
// same id as its server route (server/src/reports/<id>). The URL hash #/<id> opens it.
import SalesDashboard from './SalesDashboard.jsx';

export const reports = [
  { id: 'sdashboard', title: 'Sales dashboard', component: SalesDashboard },
];
