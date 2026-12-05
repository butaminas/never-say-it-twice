import { Navigation } from './components/Navigation.js';
import { ClientList } from './components/ClientList.js';
import { StatusFooter } from './components/footer/StatusFooter.js';
import { ClientStore } from './stores/ClientStore.js';
import { UserStore } from './stores/UserStore.js';

const clients = new ClientStore();
const users = new UserStore();

async function render() {
  const user = await users.loadCurrent().catch(() => null);
  const list = await clients.refresh().catch(() => []);
  document.getElementById('app').innerHTML =
    Navigation({ user }) + ClientList({ clients: list }) + StatusFooter({ lastRefresh: new Date().toLocaleTimeString() });
}

render();
