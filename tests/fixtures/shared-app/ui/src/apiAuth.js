const TOKEN_KEY = 'pulse-login-token';

export function getToken() {
  return globalThis.localStorage?.getItem(TOKEN_KEY) ?? '';
}

export function setToken(token) {
  globalThis.localStorage?.setItem(TOKEN_KEY, token);
}

// Headers every API call must send so the server knows who is asking.
export function authHeaders() {
  return { 'X-Pulse-Key': getToken() };
}
