// Vendored minimal axios-compatible client (get/post/put/delete, JSON only).
// Adds the login token header to every request, like an axios request interceptor.
import { authHeaders } from '../apiAuth.js';

async function request(method, url, data) {
  const response = await fetch(url, {
    method,
    headers: { 'content-type': 'application/json', ...authHeaders() },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!response.ok) {
    const error = new Error(`Request failed with status code ${response.status}`);
    error.response = response;
    throw error;
  }
  const text = await response.text();
  return { status: response.status, data: text ? JSON.parse(text) : null };
}

const axios = {
  get: (url) => request('GET', url),
  post: (url, data) => request('POST', url, data),
  put: (url, data) => request('PUT', url, data),
  delete: (url) => request('DELETE', url),
};

export default axios;
