// Address, token and deploy commands of a reverse probe, with its live connection state.
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CopyField } from '@/lib/copy-field';
import { formatTime, Segmented, Select } from '@/lib/shared';
import { Dot, Field, Note } from '@/lib/ui';

const isLoopback = url => { try { return /^(localhost|127\.|\[::1\])/.test(new URL(url).hostname); } catch { return false; } };

// key -> [tab, label, command from the panel's script, command from GitHub's script]
const METHODS = {
  script: ['一键脚本', '一键脚本（Docker，root）', 'script', 'scriptGithub'],
  systemd: ['二进制 systemd', '一键脚本（二进制 + systemd，root）', 'scriptBinary', 'scriptBinaryGithub'],
  docker: ['docker run', 'docker run', 'docker'],
  binary: ['Linux / macOS', 'Linux / macOS 二进制（自备 miaospeed）', 'binary'],
  windows: ['Windows', 'Windows 二进制（自备 miaospeed.exe）', 'windows']
};

function LinkState({ place }) {
  const online = place?.online === true;
  const items = online
    ? [`连接数 ${place.sessions ?? '-'}`, `版本 ${place.version || '-'}`, `IP ${place.remote || '-'}`]
    : [`最后在线 ${formatTime(place?.lastSeen)}`];
  return <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border px-3 py-1.5 text-xs">
    <span className="flex items-center gap-1.5 font-medium"><Dot tone={online ? 'ok' : 'warn'} className={online ? '' : 'animate-pulse'} />{online ? '在线' : '等待连接'}</span>
    {items.map(item => <span key={item} className="font-mono text-[11px] text-muted-foreground">{item}</span>)}
  </div>;
}

export function PlaceInstall({ info, place, onCopied, onClose, notify }) {
  const [method, setMethod] = useState('script');
  const [source, setSource] = useState('panel');
  const [, label, panelKey, githubKey] = METHODS[method];
  const command = info[githubKey && source === 'github' ? githubKey : panelKey];
  return <div className="grid min-w-0 gap-3">
    <DialogHeader className="pr-6"><DialogTitle className="break-all">部署反向探针：{info.backend.name}</DialogTitle></DialogHeader>
    <LinkState place={place} />
    {info.secure === false && <Note tone="warning">ws:// 未加密，token 和节点配置明文传输；可用 HTTPS 域名打开面板或设置 MIAOSPEED_PUBLIC_URL=wss://域名 后重置 token。</Note>}
    {isLoopback(info.url) && <Note tone="danger">主控地址是 localhost，其他机器无法连接；用域名或 IP 打开面板后重置 token。</Note>}
    <CopyField label="主控地址" value={info.url} notify={notify} />
    <CopyField label="token（关闭后不再显示，可重置）" value={info.token} notify={notify} onCopied={onCopied} />
    <div className="grid min-w-0 gap-2 border-t pt-3">
      <div className="overflow-x-auto"><Segmented size="sm" value={method} onChange={setMethod} options={Object.entries(METHODS).map(([key, [tab]]) => [key, tab])} /></div>
      <Field label="脚本来源"><Select value={source} onChange={setSource} disabled={!githubKey}><option value="panel">面板（校验 SHA-256，失败回退 GitHub）</option><option value="github">GitHub（国内 IP 走镜像）</option></Select></Field>
      <CopyField label={label} value={command} notify={notify} onCopied={onCopied} className="max-h-52" />
    </div>
    <DialogFooter><Button type="button" variant="outline" onClick={onClose}>关闭</Button></DialogFooter>
  </div>;
}
