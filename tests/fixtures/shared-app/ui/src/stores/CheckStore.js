import axios from '../vendor/axios.js';
import { apiUrl } from '../config.js';

export class CheckStore {
  checks = [];
  total = 0;

  async refresh({ tag, slug } = {}) {
    const params = new URLSearchParams();
    if (tag) params.set('tag', tag);
    if (slug) params.set('slug', slug);
    const response = await axios.get(`${apiUrl}checks?${params}`);
    this.checks = response.data.checks;
    this.total = response.data.total;
    return this.checks;
  }
}
