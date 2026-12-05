import axios from '../vendor/axios.js';
import { apiUrl } from '../config.js';

export class ClientStore {
  clients = [];

  async refresh() {
    const response = await axios.get(`${apiUrl}clients`);
    this.clients = response.data;
    return this.clients;
  }

  async rename(id, name) {
    await axios.put(`${apiUrl}clients/${id}`, { name });
    return this.refresh();
  }

  async remove(id) {
    await axios.delete(`${apiUrl}clients/${id}`);
    return this.refresh();
  }
}
