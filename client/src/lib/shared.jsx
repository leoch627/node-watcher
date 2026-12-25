// Helpers shared by the dashboard pages.
import { ChevronDown } from 'lucide-react';

export async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  const data = await response.json();
  if (!response.ok || data.success === false) {
    const error = new Error(data.error || `HTTP ${response.status}`);
    error.status = response.status;
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new Event('auth-required'));
    }
    throw error;
  }
  return data;
}

export function formatTime(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }).format(new Date(value));
}

export function readStored(key, fallback) {
  try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}

export function readStoredJSON(key) {
  try { const value = JSON.parse(readStored(key, '{}')); return value && typeof value === 'object' && !Array.isArray(value) ? value : {}; } catch { return {}; }
}

export function writeStored(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* storage unavailable */ }
}

export function regionFlag(code) {
  const value = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(value)) return '';
  return String.fromCodePoint(...[...value].map(char => 0x1F1E6 + char.charCodeAt(0) - 65));
}

// Main latency: the 1-RTT delay (one request round trip) when that setting is on and miaospeed
// measured it, otherwise the HTTP delay including connection setup.
export const mainDelay = (status, oneRtt) => (oneRtt && status?.rtt ? status.rtt : status?.responseTime) ?? null;

export const backendTypeLabels = { local: '本机', forward: '正向', reverse: '反向' };

export function Select({ value, onChange, children, className = '', ...props }) {
  return <div className={`relative ${className}`}><select className="h-8 w-full appearance-none rounded-md border bg-background pl-2.5 pr-7 text-xs outline-none focus:ring-2 focus:ring-ring disabled:opacity-50" value={value} onChange={e => onChange(e.target.value)} {...props}>{children}</select><ChevronDown className="pointer-events-none absolute right-2 top-2.5 size-3.5 text-muted-foreground" /></div>;
}

export function EmptyRow({ columns, children }) {
  return <tr><td colSpan={columns} className="h-32 text-center text-sm text-muted-foreground">{children}</td></tr>;
}

export function PageHeader({ title, description, actions }) {
  return <div className="mb-3 flex min-h-8 flex-wrap items-center justify-between gap-x-4 gap-y-2">
    <div className="flex min-w-0 flex-wrap items-baseline gap-x-3"><h1 className="text-base font-semibold">{title}</h1>{description && <p className="text-xs text-muted-foreground">{description}</p>}</div>
    {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
  </div>;
}

// Segmented control: options = [[value, label], ...].
export function Segmented({ value, onChange, options, className = '', size = 'default' }) {
  return <div className={`inline-flex shrink-0 rounded-md border bg-muted/60 p-0.5 ${className}`} role="radiogroup">
    {options.map(([key, label]) => <button key={key} type="button" role="radio" aria-checked={value === key} onClick={() => onChange(key)}
      className={`${size === 'sm' ? 'h-6 px-2 text-xs' : 'h-8 px-3 text-sm'} whitespace-nowrap rounded-[5px] transition-colors ${value === key ? 'bg-background font-medium text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>)}
  </div>;
}
