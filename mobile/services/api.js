import axios from 'axios';
import { API_BASE_URL } from '../config';

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 20000,
});

export function setAuthToken(token) {
  if (!token) {
    delete api.defaults.headers.common.Authorization;
    return;
  }
  api.defaults.headers.common.Authorization = `Bearer ${token}`;
}

// Called when the server rejects the saved sign-in (expired or revoked token).
// App.js points this at the store; kept as a hook to avoid an import cycle.
let onUnauthorized = null;
export function setUnauthorizedHandler(fn) {
  onUnauthorized = fn;
}

api.interceptors.response.use(undefined, (error) => {
  const url = String(error?.config?.url || '');
  if (error?.response?.status === 401 && !url.startsWith('/api/auth/') && onUnauthorized) {
    onUnauthorized();
  }
  return Promise.reject(error);
});

// True when the request never got an answer (no network, server off, timeout).
export function isOffline(error) {
  return Boolean(error) && !error.response;
}

export const OFFLINE_MESSAGE = "Can't reach the server. Check Wi-Fi or mobile data.";

export function errorMessage(error, fallback = 'Something went wrong') {
  if (isOffline(error)) return OFFLINE_MESSAGE;
  return error?.response?.data?.message || error?.message || fallback;
}
