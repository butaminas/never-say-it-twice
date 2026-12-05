import axios from '../vendor/axios.js';
import { apiUrl } from '../config.js';

export class UserStore {
  current = null;

  async loadCurrent() {
    const response = await axios.get(`${apiUrl}me`);
    this.current = response.data;
    return this.current;
  }

  async changePassword(oldPassword, newPassword) {
    await axios.post(`${apiUrl}me/password`, { oldPassword, newPassword });
  }
}
