// Web dashboard entrypoint.
import { ApiClient } from './api/client.js';
import { Dashboard } from './components/Dashboard.js';

const client = new ApiClient('/api');
const dashboard = new Dashboard(client);
dashboard.mount(document.getElementById('root'));
