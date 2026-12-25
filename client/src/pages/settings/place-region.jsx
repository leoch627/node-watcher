import { Select } from '@/lib/shared';

// Probe location; value is null while it is not set.
export function RegionSelect({ value, onChange, ...props }) {
  return <Select value={value || ''} onChange={next => onChange(next || null)} {...props}><option value="">未设置</option><option value="cn">国内</option><option value="overseas">海外</option></Select>;
}
