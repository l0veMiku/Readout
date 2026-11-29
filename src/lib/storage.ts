import type { AIConfig } from '../types.ts';

const ENDPOINT_KEY = 'readout.endpoint';
const KEY_KEY = 'readout.key';
const RETAIN_KEY = 'readout.retain';

export interface Endpoint {
  baseUrl: string;
  model: string;
}

export function loadEndpoint(): Endpoint | null {
  try {
    const raw = localStorage.getItem(ENDPOINT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Endpoint> | null;
    if (typeof parsed?.baseUrl === 'string' && typeof parsed.model === 'string') return { baseUrl: parsed.baseUrl, model: parsed.model };
  } catch {
    /* 存储不可用时按未配置处理 */
  }
  return null;
}

export function loadKey() {
  try {
    return sessionStorage.getItem(KEY_KEY) ?? '';
  } catch {
    return '';
  }
}

export function loadRetain() {
  try {
    return localStorage.getItem(RETAIN_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveRetain(on: boolean) {
  try {
    if (on) localStorage.setItem(RETAIN_KEY, '1');
    else localStorage.removeItem(RETAIN_KEY);
  } catch {
    /* 忽略：偏好存不下时仍可按当前会话处理 */
  }
}

export function saveConfig(config: AIConfig) {
  try {
    localStorage.setItem(ENDPOINT_KEY, JSON.stringify({ baseUrl: config.baseUrl, model: config.model }));
  } catch {
    /* 忽略：仅本次会话内可用 */
  }
  try {
    if (config.apiKey) sessionStorage.setItem(KEY_KEY, config.apiKey);
    else sessionStorage.removeItem(KEY_KEY);
  } catch {
    /* 忽略 */
  }
}
