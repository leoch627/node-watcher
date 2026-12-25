import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  Activity, Bell, Cable, Check, Copy, FileImage, Globe2, Import, KeyRound, LoaderCircle, LockKeyhole, LogIn, LogOut, Mail,
  Pencil, Play, Plus, RefreshCw, RotateCcw, ScrollText, Search, Send, Settings2, ShieldCheck, Smartphone, Timer, Trash2,
  WandSparkles, X, Zap
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipProvider } from '@/components/ui/tooltip';
import { api, backendTypeLabels, EmptyRow, formatTime, PageHeader, readStored, Select, writeStored } from '@/lib/shared';
import { LatencyPage } from '@/latency';
import { DeepTestView } from '@/deep-test';
import { ReportViewer } from '@/report-viewer';
import './styles.css';

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value < 0) return '-';
  if (value < 1024 * 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(1)} MB`;
  if (value < 1024 * 1024 * 1024 * 1024) return `${(value / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  return `${(value / (1024 * 1024 * 1024 * 1024)).toFixed(2)} TB`;
}

function QuotaCell({ userinfo }) {
  if (!userinfo) return <span className="text-muted-foreground">-</span>;
  const used = (Number(userinfo.upload) || 0) + (Number(userinfo.download) || 0);
  const total = Number(userinfo.total) || 0;
  const ratio = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : null;
  const expireMs = userinfo.expire ? Number(userinfo.expire) * 1000 : null;
  const daysLeft = expireMs ? Math.ceil((expireMs - Date.now()) / 86400000) : null;
  const expireDate = expireMs ? new Intl.DateTimeFormat('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(expireMs)) : null;
  if (total <= 0 && used <= 0 && !expireDate) return <span className="text-muted-foreground">-</span>;
  const tip = [
    total > 0 ? `已用 ${formatBytes(used)} / ${formatBytes(total)}（上传 ${formatBytes(userinfo.upload || 0)}，下载 ${formatBytes(userinfo.download || 0)}）` : used > 0 ? `已用 ${formatBytes(used)}` : '',
    expireDate ? `到期时间：${expireDate}${daysLeft !== null ? (daysLeft < 0 ? '（已过期）' : `（剩余 ${daysLeft} 天）`) : ''}` : ''
  ].filter(Boolean).join('\n');
  const highUsage = ratio !== null && ratio >= 90;
  const soonExpire = daysLeft !== null && daysLeft <= 7;
  return <Tooltip content={tip}>
    <div className="min-w-32 text-xs tabular-nums">
      {total > 0 ? (
        <div>
          <div className="flex items-center justify-between gap-1.5">
            <span className={highUsage ? 'font-medium text-red-700' : ''}>{formatBytes(used)} / {formatBytes(total)}</span>
            <span className="text-muted-foreground">{ratio}%</span>
          </div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-zinc-200">
            <div className={`h-full ${highUsage ? 'bg-red-500' : ratio >= 75 ? 'bg-amber-500' : 'bg-zinc-800'}`} style={{ width: `${ratio}%` }} />
          </div>
        </div>
      ) : used > 0 ? <div>已用 {formatBytes(used)}</div> : null}
      {expireDate && (
        <div className={`mt-0.5 ${daysLeft < 0 ? 'font-medium text-red-700' : soonExpire ? 'font-medium text-amber-700' : 'text-muted-foreground'}`}>
          {daysLeft !== null && daysLeft < 0 ? `已过期 (${expireDate})` : daysLeft !== null && daysLeft <= 30 ? `剩 ${daysLeft} 天 (${expireDate})` : `${expireDate} 到期`}
        </div>
      )}
    </div>
  </Tooltip>;
}

function CopyField({ label, value, notify }) {
  const copy = async () => {
    try { await navigator.clipboard.writeText(value); notify('已复制'); } catch { notify('复制失败，请手动选择文本', true); }
  };
  return <div className="grid gap-1.5">
    <div className="flex items-center justify-between text-xs font-medium text-muted-foreground"><span>{label}</span><Button size="sm" variant="ghost" type="button" onClick={copy}><Copy />复制</Button></div>
    <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-muted/40 p-3 font-mono text-xs">{value}</pre>
  </div>;
}

function BackendState({ backend }) {
  if (!backend.enabled) return <Badge variant="outline">已停用</Badge>;
  if (backend.online) return <Badge variant="success">在线{backend.type === 'reverse' && backend.sessions > 1 ? ` ×${backend.sessions}` : ''}</Badge>;
  if (backend.online === false) return <Tooltip content={backend.error || '未连接'}><span><Badge variant="danger">离线</Badge></span></Tooltip>;
  return <Badge variant="outline">检测中</Badge>;
}

function ConnectDetails({ info, notify }) {
  const [source, setSource] = useState('panel');
  const github = source === 'github';
  return <div className="grid gap-4">
    <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">token 只显示这一次。每台机器运行一个 miaospeed，主动连接主控，自身不需要开放端口；丢失 token 后可重置。</div>
    {!info.secure && <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">当前地址是不加密的 ws://，测试任务里包含节点密码，只建议在局域网使用。公网请让主控通过 HTTPS 访问（域名 + Let's Encrypt 证书），或设置 MIAOSPEED_PUBLIC_URL=wss://你的域名。</div>}
    <label className="grid gap-1.5 text-xs font-medium text-muted-foreground">安装脚本来源
      <select className="h-9 rounded-md border bg-background px-2 text-sm text-foreground" value={source} onChange={event => setSource(event.target.value)}>
        <option value="panel">本面板（推荐，下载失败才用 GitHub）</option>
        <option value="github">GitHub（国内 IP 自动走镜像）</option>
      </select>
    </label>
    <CopyField label="一键部署 · Docker（推荐，自动安装 Docker；需要 root）" value={github ? info.scriptGithub : info.script} notify={notify} />
    <CopyField label="一键部署 · 二进制（systemd 服务，不装 Docker，适合树莓派 / 小内存机器；需要 root）" value={github ? info.scriptBinaryGithub : info.scriptBinary} notify={notify} />
    <CopyField label="Docker（支持 amd64 / arm64 / 树莓派 armv7）" value={info.docker} notify={notify} />
    <CopyField label="Linux / macOS 二进制" value={info.binary} notify={notify} />
    <CopyField label="Windows" value={info.windows} notify={notify} />
  </div>;
}

const emptyForward = { name: '', url: '', token: '', buildToken: '', serverMode: 'public', fingerprint: '', ca: '', servername: '', clientMode: 'none', clientCert: '', clientKey: '' };

// Files and start command for a backend using a generated mTLS set (miaospeed -mtls -clientca).
function mtlsSetup(bundle, form) {
  let port = '8765';
  let wsPath = '/';
  try { const url = new URL(form.url); port = url.port || (url.protocol === 'wss:' ? '443' : '80'); wsPath = url.pathname || '/'; } catch { /* defaults */ }
  const files = [['ca.crt', bundle.ca], ['server.crt', bundle.serverCert], ['server.key', bundle.serverKey]]
    .map(([file, text]) => `cat > ${file} <<'EOF'\n${text.trim()}\nEOF`).join('\n');
  const token = form.token ? `'${form.token.replace(/'/g, "'\\''")}'` : '<token>';
  return `mkdir -p ~/miaospeed-tls && cd ~/miaospeed-tls\n${files}\nchmod 600 server.key\n./miaospeed server -bind 0.0.0.0:${port} -path '${wsPath}' -token ${token} -mtls -serverpublickey server.crt -serverprivatekey server.key -clientca ca.crt -upload`;
}

// Add / edit a forward backend. On edit, empty secret fields keep what is stored.
function ForwardDialog({ open, editing, onClose, onSaved, notify }) {
  const [form, setForm] = useState(emptyForward);
  const [busy, setBusy] = useState('');
  const [bundle, setBundle] = useState(null);
  const [peeked, setPeeked] = useState(null);
  useEffect(() => {
    if (!open) return;
    setBundle(null); setPeeked(null);
    setForm(editing ? {
      ...emptyForward, name: editing.name, url: editing.url || '',
      serverMode: editing.pinned ? 'pin' : editing.customCa ? 'ca' : 'public', servername: editing.servername || '',
      clientMode: editing.mtls ? 'use' : 'none'
    } : emptyForward);
  }, [open, editing?.id]);
  const field = key => ({ value: form[key], onChange: e => setForm(current => ({ ...current, [key]: e.target.value })) });
  const keep = editing ? '留空保持不变' : '';
  const generate = async () => {
    setBusy('generate');
    try {
      const result = await api('/api/backends/mtls', { method: 'POST', body: JSON.stringify({ url: form.url, name: form.name }) });
      setBundle(result);
      setForm(current => ({ ...current, serverMode: 'ca', ca: result.ca, clientMode: 'use', clientCert: result.clientCert, clientKey: result.clientKey, fingerprint: '' }));
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const peek = async () => {
    setBusy('peek');
    try {
      const { certificate } = await api('/api/backends/peek-cert', { method: 'POST', body: JSON.stringify({ url: form.url, servername: form.servername || undefined }) });
      setPeeked(certificate);
      setForm(current => ({ ...current, fingerprint: certificate.fingerprint }));
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const submit = async event => {
    event.preventDefault();
    const optional = value => (editing && !value ? undefined : value);
    if (form.serverMode === 'pin' && !form.fingerprint && !editing?.pinned) return notify('请填写或读取证书指纹', true);
    if (form.serverMode === 'ca' && !form.ca && !editing?.customCa) return notify('请填写 CA 证书', true);
    if (form.clientMode === 'use' && !(form.clientCert && form.clientKey) && !editing?.mtls) return notify('请填写客户端证书和私钥', true);
    const body = {
      name: form.name, url: form.url, token: optional(form.token), buildToken: optional(form.buildToken),
      fingerprint: form.serverMode === 'pin' ? optional(form.fingerprint) : '',
      ca: form.serverMode === 'ca' ? optional(form.ca) : '',
      servername: form.serverMode === 'public' ? '' : form.servername,
      clientCert: form.clientMode === 'use' ? optional(form.clientCert) : '',
      clientKey: form.clientMode === 'use' ? optional(form.clientKey) : ''
    };
    setBusy('save');
    try {
      if (editing) await api(`/api/backends/${editing.id}`, { method: 'PATCH', body: JSON.stringify(body) });
      else await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'forward', ...body }) });
      notify(editing ? '后端已更新' : '后端已添加');
      onSaved();
    } catch (error) { notify(error.message, true); } finally { setBusy(''); }
  };
  const secure = form.url.trim().startsWith('wss://');
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-h-[90vh] max-w-2xl overflow-y-auto"><form onSubmit={submit} className="grid gap-4">
      <DialogHeader><DialogTitle>{editing ? `编辑正向后端：${editing.name}` : '添加正向后端'}</DialogTitle><DialogDescription>主控主动连接一个已在运行的 miaospeed server。</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">名称<Input {...field('name')} placeholder="例如：上海联通" maxLength={40} required /></label>
      <label className="grid gap-2 text-sm font-medium">地址<Input {...field('url')} placeholder="wss://example.com:8765/path" required /></label>
      <label className="grid gap-2 text-sm font-medium">token<Input {...field('token')} type="password" autoComplete="off" required={!editing} placeholder={keep} /></label>
      <label className="grid gap-2 text-sm font-medium">编译 token（可选，自行编译的 miaospeed 才需要）<Input {...field('buildToken')} autoComplete="off" placeholder={keep} /></label>
      <div className={`grid gap-3 rounded-md border p-3 ${secure ? '' : 'opacity-60'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2"><div className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck className="size-4" />TLS / 双向认证（仅 wss://）</div>
          <Button type="button" size="sm" variant="outline" onClick={generate} disabled={!secure || Boolean(busy)}>{busy === 'generate' ? <LoaderCircle className="animate-spin" /> : <WandSparkles />}一键生成 mTLS 证书</Button></div>
        <label className="grid gap-2 text-sm font-medium">服务器证书校验<Select value={form.serverMode} onChange={value => setForm(current => ({ ...current, serverMode: value }))} disabled={!secure}>
          <option value="public">公共 CA（Let's Encrypt 等，按域名校验）</option><option value="pin">固定指纹（miaospeed -mtls 内置证书 / 自签证书）</option><option value="ca">自定义 CA（-serverpublickey 用自己的 CA 签发）</option>
        </Select></label>
        {form.serverMode === 'pin' && <div className="grid gap-2"><div className="flex gap-2"><Input {...field('fingerprint')} placeholder={editing?.pinned ? '留空保持不变（SHA-256）' : 'SHA-256 指纹，可点击读取'} className="font-mono text-xs" /><Button type="button" variant="outline" onClick={peek} disabled={!secure || Boolean(busy)}>{busy === 'peek' ? <LoaderCircle className="animate-spin" /> : <Search />}读取</Button></div>
          {peeked && <div className="rounded-md border bg-muted/40 p-2 font-mono text-[11px] leading-5 text-muted-foreground"><div>主体：{peeked.subject?.replace(/\n/g, ', ')}</div><div>签发：{peeked.issuer?.replace(/\n/g, ', ')}</div><div>有效期至：{peeked.validTo}</div><div className="text-amber-700">请确认这是你的后端（首次读取无法防中间人）；保存后只接受这张证书。</div></div>}</div>}
        {form.serverMode === 'ca' && <label className="grid gap-2 text-sm font-medium">CA 证书（PEM）<Textarea {...field('ca')} rows={4} className="font-mono text-xs" placeholder={editing?.customCa ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></label>}
        {form.serverMode !== 'public' && <label className="grid gap-2 text-sm font-medium">证书域名（可选，证书里的名字与地址不同时填写）<Input {...field('servername')} placeholder="例如：miaospeed.example.com" /></label>}
        <label className="grid gap-2 text-sm font-medium">客户端证书（miaospeed -clientca）<Select value={form.clientMode} onChange={value => setForm(current => ({ ...current, clientMode: value }))} disabled={!secure}><option value="none">不使用</option><option value="use">出示客户端证书</option></Select></label>
        {form.clientMode === 'use' && <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-2 text-sm font-medium">证书（PEM）<Textarea {...field('clientCert')} rows={4} className="font-mono text-xs" placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN CERTIFICATE-----'} /></label>
          <label className="grid gap-2 text-sm font-medium">私钥（PEM）<Textarea {...field('clientKey')} rows={4} className="font-mono text-xs" placeholder={editing?.mtls ? '留空保持不变' : '-----BEGIN PRIVATE KEY-----'} /></label>
        </div>}
        <p className="text-xs text-muted-foreground">miaospeed 的 -clientca 是「出示了就校验」：证书不对会被拒绝，但不带证书的客户端仍可连接，身份认证仍以 token 为准。</p>
        {bundle && <div className="grid gap-3 rounded-md border border-emerald-200 bg-emerald-50/60 p-3">
          <div className="text-xs text-emerald-900">已生成一套证书（CA 私钥不保存）。在后端机器上运行下面的命令写入证书并启动 miaospeed，然后保存此后端。</div>
          <CopyField label="后端机器（miaospeed 与证书放同一目录）" value={mtlsSetup(bundle, form)} notify={notify} />
        </div>}
      </div>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={busy === 'save'}>{busy === 'save' ? <LoaderCircle className="animate-spin" /> : editing ? <Check /> : <Plus />}{editing ? '保存' : '添加'}</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function BackendsSection({ notify }) {
  const [data, setData] = useState({ backends: [], reverseBase: '' });
  const [busy, setBusy] = useState('');
  const [connect, setConnect] = useState(null);
  const [adding, setAdding] = useState(false);
  const [forward, setForward] = useState(null); // { editing } while the forward dialog is open
  const [name, setName] = useState('');
  const load = async () => { try { setData(await api('/api/backends')); } catch (error) { notify(error.message, true); } };
  useEffect(() => { load(); const timer = setInterval(load, 10000); return () => clearInterval(timer); }, []);
  const act = async (key, run) => { setBusy(key); try { await run(); await load(); } catch (error) { notify(error.message, true); } finally { setBusy(''); } };
  const create = event => {
    event.preventDefault();
    act('create', async () => {
      const result = await api('/api/backends', { method: 'POST', body: JSON.stringify({ type: 'reverse', name }) });
      setAdding(false); setName('');
      setConnect(result);
    });
  };
  const rotate = backend => { if (!confirm(`重置“${backend.name}”的 token？正在运行的 miaospeed 需要用新命令重新启动。`)) return; act(backend.id, async () => setConnect(await api(`/api/backends/${backend.id}/rotate`, { method: 'POST', body: '{}' }))); };
  const remove = backend => { if (!confirm(`删除后端“${backend.name}”？`)) return; act(backend.id, () => api(`/api/backends/${backend.id}`, { method: 'DELETE' })); };
  const patch = (backend, body) => act(backend.id, () => api(`/api/backends/${backend.id}`, { method: 'PATCH', body: JSON.stringify(body) }));
  const toggle = backend => {
    if (backend.type === 'local' && backend.enabled && !confirm('停用本机 miaospeed？进程会被停止，重新启用后自动启动。')) return;
    patch(backend, { enabled: !backend.enabled });
  };
  return <section className="rounded-lg border bg-card p-6 shadow-sm">
    <div className="mb-2 flex items-center gap-2"><Cable className="size-4" /><h2 className="text-base font-semibold">miaospeed 后端</h2></div>
    <p className="mb-5 text-sm text-muted-foreground">深度测试在这些后端上运行。正向：填写已有 miaospeed 的地址和 token（例如给 Koipy 用的后端），可配置 mTLS；反向：在 NAT 后的机器上运行 miaospeed，主动连接主控 {data.reverseBase && <span className="font-mono text-xs">{data.reverseBase}</span>}。「启用」关闭后该后端不再被使用；「巡检」只控制是否参与定时巡检。「位置」用来判断节点是否被墙：国内后端都连不上、海外后端正常时，告警会写「疑似被墙」，两边至少各要一个。</p>
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[860px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2.5 font-medium">名称</th><th className="px-4 py-2.5 font-medium">类型</th><th className="px-4 py-2.5 font-medium">位置</th><th className="px-4 py-2.5 font-medium">状态</th><th className="px-4 py-2.5 font-medium">版本 / 地址</th><th className="px-4 py-2.5 font-medium">启用</th><th className="px-4 py-2.5 font-medium">巡检</th><th className="px-4 py-2.5 text-right font-medium">操作</th></tr></thead>
      <tbody>{data.backends.length === 0 && <EmptyRow columns={8}>没有可用后端（本机 miaospeed 未安装）</EmptyRow>}{data.backends.map(backend => <tr key={backend.id} className="border-t">
        <td className="px-4 py-3"><div className="font-medium">{backend.name}</div><div className="mt-0.5 font-mono text-[11px] text-muted-foreground">{backend.id}</div></td>
        <td className="px-4 py-3"><div className="flex flex-wrap gap-1"><Badge variant="outline">{backendTypeLabels[backend.type]}</Badge>{backend.mtls && <Tooltip content="出示客户端证书（mTLS）"><span><Badge variant="outline">mTLS</Badge></span></Tooltip>}{(backend.pinned || backend.customCa) && <Tooltip content={backend.pinned ? '固定证书指纹' : '自定义 CA'}><span><Badge variant="outline">{backend.pinned ? '指纹' : 'CA'}</Badge></span></Tooltip>}</div></td>
        <td className="px-4 py-3"><Select aria-label={`${backend.name} 的位置`} value={backend.region || ''} onChange={value => patch(backend, { region: value || null })}><option value="">未设置</option><option value="cn">国内</option><option value="overseas">海外</option></Select></td>
        <td className="whitespace-nowrap px-4 py-3"><BackendState backend={backend} />{backend.type === 'reverse' && !backend.online && backend.lastSeen && <div className="mt-1 text-[11px] text-muted-foreground">最后在线 {formatTime(backend.lastSeen)}</div>}</td>
        <td className="px-4 py-3 font-mono text-xs text-muted-foreground"><div>{backend.version || '-'}</div><div className="max-w-64 truncate">{backend.url || backend.remote || ''}</div></td>
        <td className="px-4 py-3"><Switch checked={backend.enabled} onCheckedChange={() => toggle(backend)} disabled={busy === backend.id} aria-label={`启用 ${backend.name}`} /></td>
        <td className="px-4 py-3"><Switch checked={backend.monitor !== false} onCheckedChange={() => patch(backend, { monitor: backend.monitor === false })} disabled={busy === backend.id || !backend.enabled} aria-label={`${backend.name} 参与定时巡检`} /></td>
        <td className="px-3 py-3">{backend.type !== 'local' && <div className="flex justify-end gap-1">{backend.type === 'forward' && <Button size="sm" variant="ghost" onClick={() => setForward({ editing: backend })} disabled={Boolean(busy)}><Pencil />编辑</Button>}{backend.type === 'reverse' && <Button size="sm" variant="ghost" onClick={() => rotate(backend)} disabled={Boolean(busy)}><KeyRound />重置 token</Button>}<Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => remove(backend)} disabled={Boolean(busy)}><Trash2 />删除</Button></div>}</td>
      </tr>)}</tbody>
    </table></div>
    <div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" onClick={() => setAdding(true)}><Plus />添加反向后端</Button><Button variant="outline" onClick={() => setForward({ editing: null })}><Plus />添加正向后端</Button></div>
    <Dialog open={adding} onOpenChange={open => { if (!open) setAdding(false); }}>
      <DialogContent><form onSubmit={create} className="grid gap-4"><DialogHeader><DialogTitle>添加反向后端</DialogTitle><DialogDescription>创建后会给出在目标机器上运行 miaospeed 的命令。</DialogDescription></DialogHeader>
        <label className="grid gap-2 text-sm font-medium">名称<Input value={name} onChange={e => setName(e.target.value)} placeholder="例如：上海联通" maxLength={40} required /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setAdding(false)}>取消</Button><Button disabled={busy === 'create'}>{busy === 'create' ? <LoaderCircle className="animate-spin" /> : <Plus />}添加</Button></DialogFooter>
      </form></DialogContent>
    </Dialog>
    <ForwardDialog open={Boolean(forward)} editing={forward?.editing || null} onClose={() => setForward(null)} onSaved={() => { setForward(null); load(); }} notify={notify} />
    <Dialog open={Boolean(connect)} onOpenChange={open => { if (!open) setConnect(null); }}>
      <DialogContent className="max-w-2xl"><DialogHeader><DialogTitle>部署后端：{connect?.backend?.name}</DialogTitle><DialogDescription>在目标机器上运行下面任一命令，miaospeed 连上主控后即可在深度测试中选择它。</DialogDescription></DialogHeader>{connect && <ConnectDetails info={connect} notify={notify} />}<DialogFooter><Button onClick={() => setConnect(null)}>完成</Button></DialogFooter></DialogContent>
    </Dialog>
  </section>;
}

// Websites the master checks every minute, e.g. a panel that cannot report its own outage.
function SitesSection({ notify }) {
  const [sites, setSites] = useState([]);
  const [form, setForm] = useState(null); // { id?, name, url, keyword } while the dialog is open
  const [busy, setBusy] = useState(false);
  const load = async () => { try { setSites((await api('/api/site-checks')).sites); } catch (error) { notify(error.message, true); } };
  useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, []);
  const act = async run => { setBusy(true); try { await run(); await load(); } catch (error) { notify(error.message, true); } finally { setBusy(false); } };
  const save = event => {
    event.preventDefault();
    const { id, name, url, keyword } = form;
    act(async () => {
      await api(`/api/site-checks${id ? `/${id}` : ''}`, { method: id ? 'PATCH' : 'POST', body: JSON.stringify({ name, url, keyword }) });
      setForm(null); notify('网站已保存');
    });
  };
  const toggle = site => act(() => api(`/api/site-checks/${site.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !site.enabled }) }));
  const remove = site => { if (confirm(`删除网站“${site.name}”？`)) act(() => api(`/api/site-checks/${site.id}`, { method: 'DELETE' })); };
  return <section className="rounded-lg border bg-card p-6 shadow-sm">
    <div className="mb-2 flex items-center gap-2"><Globe2 className="size-4" /><h2 className="text-base font-semibold">网站监控</h2></div>
    <p className="mb-5 text-sm text-muted-foreground">主控每分钟打开一次这些网址，连续 3 次失败就通过下方「状态告警」的渠道通知，恢复后再通知一次。适合盯着自己挂了就发不出告警的面板；主控不要和被监控的网站放在同一台机器上。</p>
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[640px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-4 py-2.5 font-medium">网站</th><th className="px-4 py-2.5 font-medium">状态</th><th className="px-4 py-2.5 font-medium">上次检查</th><th className="px-4 py-2.5 font-medium">启用</th><th className="px-4 py-2.5 text-right font-medium">操作</th></tr></thead>
      <tbody>{sites.length === 0 && <EmptyRow columns={5}>尚未添加网站</EmptyRow>}{sites.map(site => <tr key={site.id} className="border-t">
        <td className="px-4 py-3"><div className="font-medium">{site.name}</div><div className="mt-0.5 max-w-72 truncate text-xs text-muted-foreground" title={site.url}>{site.url}</div></td>
        <td className="px-4 py-3">{!site.enabled ? <Badge variant="outline">已停用</Badge> : site.online == null ? <Badge variant="outline">检测中</Badge> : site.online ? <Badge variant="success">正常 {site.ms} ms</Badge> : <><Badge variant="danger">打不开</Badge><div className="mt-1 text-xs text-red-700">{site.error}</div></>}</td>
        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">{formatTime(site.lastCheck)}</td>
        <td className="px-4 py-3"><Switch checked={site.enabled} onCheckedChange={() => toggle(site)} disabled={busy} aria-label={`启用 ${site.name}`} /></td>
        <td className="px-3 py-3"><div className="flex justify-end gap-1"><Button size="sm" variant="ghost" onClick={() => setForm({ id: site.id, name: site.name, url: site.url, keyword: site.keyword || '' })} disabled={busy}><Pencil />编辑</Button><Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => remove(site)} disabled={busy}><Trash2 />删除</Button></div></td>
      </tr>)}</tbody>
    </table></div>
    <Button className="mt-4" variant="outline" onClick={() => setForm({ name: '', url: '', keyword: '' })}><Plus />添加网站</Button>
    <Dialog open={Boolean(form)} onOpenChange={open => { if (!open) setForm(null); }}>
      <DialogContent>{form && <form onSubmit={save} className="grid gap-4"><DialogHeader><DialogTitle>{form.id ? '编辑网站' : '添加网站'}</DialogTitle><DialogDescription>返回 HTTP 2xx 才算正常。请填不用登录就能打开的地址。</DialogDescription></DialogHeader>
        <label className="grid gap-2 text-sm font-medium">地址<Input type="url" value={form.url} onChange={e => setForm({ ...form, url: e.target.value })} placeholder="https://example.com/healthz" required /></label>
        <label className="grid gap-2 text-sm font-medium">名称（可不填）<Input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} maxLength={40} /></label>
        <label className="grid gap-2 text-sm font-medium">页面必须包含的文字（可不填）<Input value={form.keyword} onChange={e => setForm({ ...form, keyword: e.target.value })} maxLength={200} /></label>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setForm(null)}>取消</Button><Button disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}保存</Button></DialogFooter>
      </form>}</DialogContent>
    </Dialog>
  </section>;
}

const categoryLabels = { media: '流媒体', ai: 'AI', games: '游戏', network: '网络', search: '搜索', social: '社交' };

function UnlockSection({ notify, onSaved }) {
  const [data, setData] = useState(null);
  const [chosen, setChosen] = useState([]);
  const [regional, setRegional] = useState(true);
  const [scheduleHours, setScheduleHours] = useState(0);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    api('/api/unlock').then(result => { setData(result); setChosen(result.settings.scripts); setRegional(result.settings.regional); setScheduleHours(result.settings.scheduleHours || 0); }).catch(error => notify(error.message, true));
  }, []);
  if (!data) return null;
  const byId = new Map(data.scripts.map(item => [item.id, item]));
  const needle = query.trim().toLowerCase();
  const matches = data.scripts.filter(item => !needle || `${item.id} ${item.name} ${item.description} ${item.regions.join(' ')} ${categoryLabels[item.category] || ''}`.toLowerCase().includes(needle));
  const toggle = id => setChosen(current => (current.includes(id) ? current.filter(item => item !== id) : [...current, id]));
  const save = async () => {
    setSaving(true);
    try { await api('/api/unlock', { method: 'PUT', body: JSON.stringify({ scripts: chosen, regional, scheduleHours: Number(scheduleHours) || 0 }) }); notify('解锁检测设置已保存'); await onSaved(); } catch (error) { notify(error.message, true); } finally { setSaving(false); }
  };
  return <section className="rounded-lg border bg-card p-6 shadow-sm">
    <div className="mb-2 flex items-center gap-2"><Play className="size-4" /><h2 className="text-base font-semibold">解锁检测</h2></div>
    <p className="mb-5 text-sm text-muted-foreground">使用 miaospeed-scripts（{data.scripts.length} 个脚本）在 miaospeed 后端上检测。选中的脚本作为节点表的列，按选择顺序排列。</p>
    <div className="mb-3 flex flex-wrap gap-1.5">{chosen.map(id => <button key={id} type="button" onClick={() => toggle(id)} className="inline-flex items-center gap-1 rounded-md border bg-muted/50 px-2 py-1 text-xs hover:bg-muted">{byId.get(id)?.name || id}<X className="size-3" /></button>)}{chosen.length === 0 && <span className="text-xs text-muted-foreground">未选择，使用默认列</span>}</div>
    <div className="mb-3 flex flex-wrap items-center gap-3"><div className="relative min-w-56 flex-1 sm:max-w-sm"><Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" /><Input className="pl-9" value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索服务、地区（如 hk、jp）或分类" /></div><label className="flex items-center gap-2 text-sm"><Switch checked={regional} onCheckedChange={setRegional} />按节点地区自动追加区域服务</label></div>
    <div className="grid max-h-72 gap-1 overflow-y-auto rounded-md border p-2 sm:grid-cols-2 lg:grid-cols-3">{matches.map(item => <label key={item.id} className="flex cursor-pointer items-start gap-2 rounded px-2 py-1.5 text-sm hover:bg-muted/50"><input type="checkbox" className="mt-0.5 size-4 accent-zinc-900" checked={chosen.includes(item.id)} onChange={() => toggle(item.id)} /><span className="min-w-0"><span className="font-medium">{item.name}</span><span className="ml-1.5 text-[11px] text-muted-foreground">{categoryLabels[item.category] || item.category} · {item.regions.join('/')}</span></span></label>)}</div>
    <div className="mt-5 flex flex-wrap items-start justify-between gap-4 rounded-md border px-4 py-3">
      <span className="grid gap-1"><span className="text-sm font-medium">定时检测</span><span className="text-xs text-muted-foreground">每隔设定的小时数在默认后端上检测全部节点（0 = 关闭）。解锁状态变差时在节点表里用红点标记，并写入「日志」。{data.settings.lastScheduledAt ? ` 上次定时检测：${formatTime(data.settings.lastScheduledAt)}` : ''}</span></span>
      <label className="flex items-center gap-2 text-sm">每<Input type="number" min="0" max="720" className="w-20" value={scheduleHours} onChange={e => setScheduleHours(e.target.value)} />小时</label>
    </div>
    <div className="mt-4 flex gap-2"><Button onClick={save} disabled={saving}>{saving ? <LoaderCircle className="animate-spin" /> : <Check />}保存解锁设置</Button><Button variant="outline" onClick={() => setChosen(data.defaults)}>恢复默认</Button></div>
  </section>;
}

const logCategories = { unlock: '解锁', node: '节点', subscription: '订阅', probe: '后端', site: '网站' };
const logLevels = { info: 'bg-zinc-400', warning: 'bg-amber-500', error: 'bg-red-500' };

function LogsView({ notify }) {
  const [category, setCategory] = useState(() => readStored('nw-log-category', ''));
  const [events, setEvents] = useState(null);
  const load = async () => { try { setEvents((await api(`/api/events?limit=500${category ? `&category=${category}` : ''}`)).events); } catch (error) { notify(error.message, true); } };
  useEffect(() => { load(); const timer = setInterval(load, 15000); return () => clearInterval(timer); }, [category]);
  const choose = value => { setCategory(value); writeStored('nw-log-category', value); };
  const clear = async () => { if (!confirm('清空全部日志？')) return; try { await api('/api/events', { method: 'DELETE' }); await load(); } catch (error) { notify(error.message, true); } };
  return <div>
    <PageHeader title="日志" description="解锁变化、节点离线 / 恢复、订阅拉取和后端连接记录，保留最近 2000 条。" actions={<><Button variant="outline" onClick={load}><RefreshCw />刷新</Button><Button variant="outline" className="text-red-700 hover:text-red-800" onClick={clear} disabled={!events?.length}><Trash2 />清空日志</Button></>} />
    <div className="mb-3 flex flex-wrap gap-1.5">{[['', '全部'], ...Object.entries(logCategories)].map(([value, label]) => <Button key={value || 'all'} size="sm" variant={category === value ? 'default' : 'outline'} onClick={() => choose(value)}>{label}</Button>)}</div>
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[720px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="w-40 px-4 py-2.5 font-medium">时间</th><th className="w-20 px-4 py-2.5 font-medium">类别</th><th className="px-4 py-2.5 font-medium">事件</th></tr></thead>
      <tbody>{events === null && <EmptyRow columns={3}><LoaderCircle className="mx-auto size-4 animate-spin" /></EmptyRow>}{events?.length === 0 && <EmptyRow columns={3}>暂无日志</EmptyRow>}{events?.map(item => <tr key={item.id} className="border-t align-top">
        <td className="whitespace-nowrap px-4 py-3 tabular-nums text-muted-foreground">{formatTime(item.at)}</td>
        <td className="px-4 py-3"><Badge variant="outline">{logCategories[item.category] || item.category}</Badge></td>
        <td className="px-4 py-3"><div className="flex items-start gap-2"><span className={`mt-1.5 size-2 shrink-0 rounded-full ${logLevels[item.level] || logLevels.info}`} /><div className="min-w-0"><div className={item.level === 'error' ? 'text-red-700' : item.level === 'warning' ? 'text-amber-800' : ''}>{item.title}</div>{item.detail && <div className="mt-0.5 whitespace-pre-line text-xs text-muted-foreground">{item.detail}</div>}</div></div></td>
      </tr>)}</tbody>
    </table></div>
  </div>;
}

function LoginView({ onAuthenticated }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password })
      });
      onAuthenticated(data.username || username);
    } catch (submitError) {
      setError(submitError.message);
    } finally {
      setBusy(false);
    }
  };

  return <div className="flex min-h-screen items-center justify-center px-5 py-10">
    <main className="w-full max-w-sm rounded-lg border bg-card p-8 shadow-sm">
      <div className="mb-8 flex items-center gap-3">
        <div className="flex size-11 items-center justify-center rounded-md bg-foreground text-background"><Activity className="size-6" /></div>
        <div><h1 className="text-xl font-semibold">Node Watcher</h1><p className="mt-0.5 text-sm text-muted-foreground">节点监控控制台</p></div>
      </div>
      <form onSubmit={submit} className="grid gap-5">
        <div><div className="flex items-center gap-2"><LockKeyhole className="size-4" /><h2 className="text-base font-semibold">管理员登录</h2></div></div>
        <label className="grid gap-2 text-sm font-medium">用户名<Input autoFocus autoComplete="username" value={username} onChange={event => setUsername(event.target.value)} required /></label>
        <label className="grid gap-2 text-sm font-medium">密码<Input type="password" autoComplete="current-password" value={password} onChange={event => setPassword(event.target.value)} required /></label>
        {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
        <Button className="w-full" disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <LogIn />}登录</Button>
      </form>
    </main>
  </div>;
}

function ExcludedNodesDialog({ open, onClose, onRestored, notify }) {
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState('');
  const load = async () => {
    try {
      const data = await api('/api/nodes/excluded');
      setItems(data.excluded || []);
    } catch (error) {
      notify(error.message, true);
    }
  };
  useEffect(() => {
    if (open) load();
  }, [open]);
  const restoreOne = async id => {
    setBusy(id);
    try {
      await api(`/api/nodes/excluded/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await load();
      await onRestored();
      notify('节点已恢复');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy('');
    }
  };
  const restoreAll = async () => {
    if (!confirm(`确定恢复全部 ${items.length} 个已排除节点？`)) return;
    setBusy('all');
    try {
      await api('/api/nodes/excluded', { method: 'DELETE' });
      setItems([]);
      await onRestored();
      onClose();
      notify('已恢复全部排除节点');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy('');
    }
  };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-w-lg">
      <DialogHeader>
        <DialogTitle>已排除节点（{items.length}）</DialogTitle>
        <DialogDescription>被排除的节点不会出现在节点列表或参与检测，点击恢复可重新加回。</DialogDescription>
      </DialogHeader>
      <div className="max-h-80 divide-y overflow-y-auto rounded-md border">
        {items.length === 0 && <div className="py-8 text-center text-sm text-muted-foreground">没有已排除的节点</div>}
        {items.map(item => <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
          <div className="min-w-0">
            <div className="truncate font-medium" title={item.name}>{item.name}</div>
            {item.name !== item.id && <div className="truncate font-mono text-[11px] text-muted-foreground">{item.id}</div>}
          </div>
          <Button size="sm" variant="outline" onClick={() => restoreOne(item.id)} disabled={Boolean(busy)}>
            {busy === item.id ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}恢复
          </Button>
        </div>)}
      </div>
      <DialogFooter>
        {items.length > 0 && <Button type="button" variant="outline" onClick={restoreAll} disabled={Boolean(busy)}>{busy === 'all' ? <LoaderCircle className="animate-spin" /> : <RotateCcw />}全部恢复</Button>}
        <Button type="button" onClick={onClose}>关闭</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

// Add (subscription = null) or edit a subscription. Empty refresh interval follows the global setting.
function SubscriptionDialog({ open, subscription, globalRefresh, onClose, onSaved, notify }) {
  const [form, setForm] = useState({ name: '', url: '', refreshMinutes: '' });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (open) setForm({ name: subscription?.name || '', url: subscription?.url || '', refreshMinutes: subscription?.refreshMinutes ?? '' });
  }, [open, subscription?.id]);
  const submit = async event => {
    event.preventDefault(); setBusy(true);
    const body = JSON.stringify({ name: form.name, url: form.url, refreshMinutes: form.refreshMinutes === '' ? null : Number(form.refreshMinutes) });
    try {
      await api(subscription ? `/api/subscriptions/${subscription.id}` : '/api/subscriptions', { method: subscription ? 'PATCH' : 'POST', body });
      onClose(); await onSaved(); notify(subscription ? '订阅已保存' : '订阅已添加');
    } catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent><form onSubmit={submit} className="grid gap-5">
      <DialogHeader><DialogTitle>{subscription ? '编辑订阅' : '添加订阅'}</DialogTitle><DialogDescription>支持 Clash YAML 与 Base64 通用订阅。</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">名称<Input value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} required /></label>
      <label className="grid gap-2 text-sm font-medium">订阅 URL<Input type="url" value={form.url} onChange={event => setForm({ ...form, url: event.target.value })} required /></label>
      <label className="grid gap-2 text-sm font-medium">自动刷新间隔（分钟）<Input type="number" min="0" max="10080" step="1" value={form.refreshMinutes} onChange={event => setForm({ ...form, refreshMinutes: event.target.value })} placeholder={`留空跟随全局设置（${globalRefresh} 分钟）`} /><span className="text-xs font-normal text-muted-foreground">留空跟随设置页的全局间隔；填 0 表示不自动刷新，只手动刷新。</span></label>
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button disabled={busy}>{busy ? <LoaderCircle className="animate-spin" /> : <Check />}{subscription ? '保存' : '添加'}</Button></DialogFooter>
    </form></DialogContent>
  </Dialog>;
}

function ImportDialog({ open, editing, onClose, onSaved, notify }) {
  const [name, setName] = useState('手动导入');
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    setPreview(null);
    if (editing) {
      setName(editing.name || '手动导入');
      setContent('');
      setBusy(true);
      api(`/api/imports/${editing.id}`)
        .then(data => setContent(data.import?.content || ''))
        .catch(error => notify(error.message, true))
        .finally(() => setBusy(false));
    } else {
      setName('手动导入');
      setContent('');
    }
  }, [open, editing?.id]);
  const inspect = async () => {
    setBusy(true);
    try { setPreview(await api('/api/imports/preview', { method: 'POST', body: JSON.stringify({ content }) })); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(false); }
  };
  const submit = async () => {
    setBusy(true);
    try {
      await api(editing ? `/api/imports/${editing.id}` : '/api/imports', {
        method: editing ? 'PATCH' : 'POST',
        body: JSON.stringify({ name, content })
      });
      onClose();
      await onSaved();
      notify(editing ? '导入已保存' : '节点已导入');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy(false);
    }
  };
  return <Dialog open={open} onOpenChange={value => { if (!value) onClose(); }}>
    <DialogContent className="max-w-2xl">
      <DialogHeader><DialogTitle>{editing ? '编辑导入节点' : '导入节点'}</DialogTitle><DialogDescription>支持 VMess、VLESS、Trojan、Shadowsocks、Hysteria2/Hy2、TUIC 链接或 Clash YAML。</DialogDescription></DialogHeader>
      <label className="grid gap-2 text-sm font-medium">名称<Input value={name} onChange={event => setName(event.target.value)} /></label>
      <label className="grid gap-2 text-sm font-medium">节点内容<Textarea rows={8} className="font-mono text-xs" value={content} onChange={event => { setContent(event.target.value); setPreview(null); }} placeholder="vless://...&#10;hy2://..." /></label>
      {preview && <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm"><span className="font-medium">识别 {preview.nodeCount} 个节点</span>{preview.errors.length > 0 && <span className="ml-2 text-amber-700">{preview.errors.length} 行未识别</span>}</div>}
      <DialogFooter><Button type="button" variant="outline" onClick={onClose}>取消</Button><Button type="button" variant="outline" onClick={inspect} disabled={busy || !content}>{busy ? <LoaderCircle className="animate-spin" /> : <Search />}预检</Button><Button type="button" onClick={submit} disabled={busy || !content || (preview && preview.nodeCount === 0)}>{editing ? '保存' : '导入'}</Button></DialogFooter>
    </DialogContent>
  </Dialog>;
}

function refreshLabel(item, globalRefresh) {
  if (item.refreshMinutes === 0) return '仅手动';
  if (item.refreshMinutes == null) return `每 ${globalRefresh} 分钟（全局）`;
  return `每 ${item.refreshMinutes} 分钟`;
}

function SourcesView({ subscriptions, imports, sourceStatus, globalRefresh, reload, notify }) {
  const statusById = new Map(sourceStatus.map(item => [item.id, item]));
  const [busy, setBusy] = useState('');
  const [dialog, setDialog] = useState(null);
  const [importDialog, setImportDialog] = useState(null);
  const toggle = async item => {
    const isSub = item.kind === '订阅';
    try {
      await api(isSub ? `/api/subscriptions/${item.id}` : `/api/imports/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: item.enabled === false })
      });
      await reload();
    } catch (error) { notify(error.message, true); }
  };
  const removeSubscription = async item => { if (!confirm(`删除订阅“${item.name}”？`)) return; try { await api(`/api/subscriptions/${item.id}`, { method: 'DELETE' }); await reload(); } catch (error) { notify(error.message, true); } };
  const removeImport = async item => { if (!confirm(`删除导入“${item.name}”？`)) return; try { await api(`/api/imports/${item.id}`, { method: 'DELETE' }); await reload(); } catch (error) { notify(error.message, true); } };
  const refresh = async item => {
    setBusy(item.id);
    try { const data = await api(`/api/subscriptions/${item.id}/refresh`, { method: 'POST', body: '{}' }); notify(`“${item.name}”已刷新，${data.status?.nodeCount ?? 0} 个节点`); }
    catch (error) { notify(`“${item.name}”刷新失败：${error.message}`, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const refreshAll = async () => {
    setBusy('all');
    try { await api('/api/nodes/reload', { method: 'POST', body: '{}' }); notify('全部来源已刷新'); }
    catch (error) { notify(error.message, true); }
    finally { setBusy(''); await reload().catch(() => {}); }
  };
  const rows = [...subscriptions.map(item => ({ ...item, kind: '订阅' })), ...imports.map(item => ({ ...item, kind: '导入' }))];
  return <div>
    <PageHeader title="来源" description={`${rows.length} 个来源 · 订阅默认每 ${globalRefresh} 分钟自动刷新，可在每个订阅里单独设置`} actions={<>
      <Button variant="outline" onClick={refreshAll} disabled={Boolean(busy) || subscriptions.length === 0}>{busy === 'all' ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}全部刷新</Button>
      <Button variant="outline" onClick={() => setImportDialog({ editing: null })}><Import />导入节点</Button>
      <Button onClick={() => setDialog({ subscription: null })}><Plus />添加订阅</Button>
    </>} />
    <div className="overflow-x-auto rounded-lg border bg-card shadow-sm"><table className="w-full min-w-[980px] text-sm">
      <thead className="whitespace-nowrap bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2.5 font-medium">名称</th><th className="px-3 py-2.5 font-medium">类型</th><th className="px-3 py-2.5 font-medium">节点</th><th className="px-3 py-2.5 font-medium">流量 / 到期</th><th className="px-3 py-2.5 font-medium">拉取状态</th><th className="px-3 py-2.5 font-medium">上次更新</th><th className="px-3 py-2.5 font-medium">自动刷新</th><th className="px-3 py-2.5 font-medium">启用</th><th className="px-3 py-2.5 text-right font-medium">操作</th></tr></thead>
      <tbody>{rows.length === 0 && <EmptyRow columns={9}>尚未添加节点来源</EmptyRow>}{rows.map(item => { const health = statusById.get(item.id); const isSub = item.kind === '订阅'; return <tr key={item.id} className="border-t hover:bg-muted/35">
        <td className="px-3 py-3"><div className="font-medium">{item.name}</div>{item.url && <div className="mt-0.5 max-w-52 truncate text-xs text-muted-foreground" title={item.url}>{item.url}</div>}</td>
        <td className="px-3 py-3"><Badge variant="outline">{item.kind}</Badge></td><td className="px-3 py-3 tabular-nums">{health?.nodeCount ?? item.nodeCount ?? '-'}{health?.retiredCount ? <div className="whitespace-nowrap text-xs text-muted-foreground">另 {health.retiredCount} 个已移除</div> : null}</td>
        <td className="px-3 py-3">{isSub ? <QuotaCell userinfo={health?.userinfo} /> : <span className="text-muted-foreground">-</span>}</td>
        <td className="px-3 py-3">{health ? <Tooltip content={health.ok ? '最近一次拉取成功' : `${health.error || '失败'}${health.stale ? '\n沿用上次成功拉取的节点' : ''}`}><span className="inline-flex"><Badge variant={health.ok ? 'success' : 'danger'} className="max-w-32 truncate">{health.ok ? '正常' : health.stale ? '失败，沿用旧节点' : health.error || '失败'}</Badge></span></Tooltip> : <span className="text-muted-foreground">{item.enabled === false ? '已停用' : '待加载'}</span>}</td>
        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-muted-foreground">{isSub ? formatTime(health?.lastSuccessAt) : formatTime(item.addedAt)}</td>
        <td className="whitespace-nowrap px-3 py-3">{isSub ? <><div>{refreshLabel(item, globalRefresh)}</div>{health?.nextRefreshAt && item.enabled !== false && <div className="mt-0.5 text-xs tabular-nums text-muted-foreground">下次 {formatTime(health.nextRefreshAt)}</div>}</> : <span className="text-muted-foreground">-</span>}</td>
        <td className="px-3 py-3"><Switch checked={item.enabled !== false} onCheckedChange={() => toggle(item)} aria-label={`切换${item.kind} ${item.name}`} /></td>
        <td className="px-3 py-3"><div className="flex justify-end gap-1">
          {isSub && <Button size="sm" variant="outline" onClick={() => refresh(item)} disabled={Boolean(busy) || item.enabled === false}>{busy === item.id ? <LoaderCircle className="animate-spin" /> : <RefreshCw />}刷新</Button>}
          <Button size="sm" variant="ghost" onClick={() => isSub ? setDialog({ subscription: item }) : setImportDialog({ editing: item })}><Pencil />编辑</Button>
          <Button size="sm" variant="ghost" className="text-red-700 hover:text-red-800" onClick={() => isSub ? removeSubscription(item) : removeImport(item)}><Trash2 />删除</Button>
        </div></td>
      </tr>; })}</tbody>
    </table></div>
    <SubscriptionDialog open={Boolean(dialog)} subscription={dialog?.subscription || null} globalRefresh={globalRefresh} onClose={() => setDialog(null)} onSaved={reload} notify={notify} />
    <ImportDialog open={Boolean(importDialog)} editing={importDialog?.editing || null} onClose={() => setImportDialog(null)} onSaved={reload} notify={notify} />
  </div>;
}

function ChannelHeader({ icon: Icon, name, detail, enabled, onEnabledChange }) {
  return <div className="flex items-center justify-between gap-4">
    <div className="flex min-w-0 items-center gap-3"><div className="flex size-9 shrink-0 items-center justify-center rounded-md border bg-muted/40"><Icon className="size-4" /></div><div className="min-w-0"><div className="text-sm font-semibold">{name}</div><div className="truncate text-xs text-muted-foreground">{detail}</div></div></div>
    <Switch checked={enabled} onCheckedChange={onEnabledChange} aria-label={`启用 ${name}`} />
  </div>;
}

// When node state turns into a notification. Every alert of one check round is sent as one message.
function AlertRules({ form, setForm }) {
  const set = (key, value) => setForm({ ...form, [key]: value });
  const interval = Number(form.checkIntervalMinutes) || 5;
  const failures = Number(form.failureThreshold) || 2;
  const successes = Number(form.recoveryThreshold) || 2;
  const flapOn = form.flapDetection !== false;
  return <div className="mt-6 grid gap-5 border-t pt-6">
    <div className="grid gap-1"><div className="flex items-center gap-2 text-sm font-semibold"><Bell className="size-4" />告警规则</div>
      <p className="text-xs text-muted-foreground">一轮检测里所有节点、所有探针的变化合并成一条消息。离线告警会附上原因诊断（入口域名能否解析、端口能否连通）、离线起始时间、离线前的延迟和在线率。</p></div>
    <div className="grid gap-5 sm:grid-cols-2">
      <label className="grid gap-2 text-sm font-medium">连续失败几次才发离线告警<Input type="number" min="1" max="10" value={form.failureThreshold ?? 2} onChange={e => set('failureThreshold', Number(e.target.value))} /><span className="text-xs font-normal text-muted-foreground">约 {failures * interval} 分钟没恢复才提醒</span></label>
      <label className="grid gap-2 text-sm font-medium">连续成功几次才发恢复通知<Input type="number" min="1" max="10" value={form.recoveryThreshold ?? 2} onChange={e => set('recoveryThreshold', Number(e.target.value))} disabled={form.notifyRecovery === false} /><span className="text-xs font-normal text-muted-foreground">只恢复一下又掉线的节点不会发「恢复」再发「离线」</span></label>
    </div>
    <label className="flex items-start justify-between gap-4 rounded-md border px-4 py-3"><span className="grid gap-1"><span className="text-sm font-medium">发送恢复通知</span><span className="text-xs text-muted-foreground">关闭后只在节点离线时提醒，恢复只记录到日志。</span></span><Switch checked={form.notifyRecovery !== false} onCheckedChange={value => set('notifyRecovery', value)} aria-label="发送恢复通知" /></label>
    <div className="grid gap-4 rounded-md border px-4 py-3">
      <label className="flex items-start justify-between gap-4"><span className="grid gap-1"><span className="text-sm font-medium">抖动抑制</span><span className="text-xs text-muted-foreground">节点在 {form.flapWindowMinutes ?? 60} 分钟内掉线 {form.flapCount ?? 3} 次，只发一条「频繁掉线」，之后暂停它的提醒；连续 {form.flapWindowMinutes ?? 60} 分钟没有状态变化后，再发一条它最终是在线还是离线。</span></span><Switch checked={flapOn} onCheckedChange={value => set('flapDetection', value)} aria-label="抖动抑制" /></label>
      {flapOn && <div className="grid gap-4 sm:grid-cols-2">
        <label className="grid gap-2 text-sm font-medium">观察窗口（分钟）<Input type="number" min="10" max="1440" value={form.flapWindowMinutes ?? 60} onChange={e => set('flapWindowMinutes', Number(e.target.value))} /></label>
        <label className="grid gap-2 text-sm font-medium">窗口内掉线几次算抖动<Input type="number" min="2" max="10" value={form.flapCount ?? 3} onChange={e => set('flapCount', Number(e.target.value))} /></label>
      </div>}
    </div>
  </div>;
}

function SettingsView({ config, notifications, onSaved, notify }) {
  const defaultMonitoring = { checkIntervalMinutes: 5, timeoutSeconds: 10, retryAttempts: 1, failureThreshold: 2, recoveryThreshold: 2, notifyRecovery: true, flapDetection: true, flapCount: 3, flapWindowMinutes: 60, subscriptionRefreshMinutes: 30, pruneRemovedNodes: false, customHealthCheckUrl: '', unifiedDelay: true };
  const [monitoringForm, setMonitoringForm] = useState(config || defaultMonitoring);
  const [channels, setChannels] = useState({
    bark: { enabled: false, url: '' },
    email: { enabled: false, host: 'smtp.gmail.com', port: 587, secure: false, auth: { user: '', pass: '' }, from: '', to: '' },
    telegram: { enabled: false, botToken: '', chatId: '' }
  });
  const [saving, setSaving] = useState('');
  const monitoringKey = JSON.stringify(config || defaultMonitoring);
  const notificationsKey = JSON.stringify(notifications || {});

  useEffect(() => setMonitoringForm(config || defaultMonitoring), [monitoringKey]);
  useEffect(() => {
    if (!notifications) return;
    setChannels({
      bark: { ...notifications.bark, url: '' },
      email: { ...notifications.email, auth: { ...notifications.email.auth, pass: '' } },
      telegram: { ...notifications.telegram, botToken: '' }
    });
  }, [notificationsKey]);

  const updateChannel = (type, values) => setChannels(current => ({
    ...current,
    [type]: { ...current[type], ...values }
  }));
  const updateEmailAuth = values => setChannels(current => ({
    ...current,
    email: { ...current.email, auth: { ...current.email.auth, ...values } }
  }));
  const channelPayload = type => {
    const value = channels[type];
    if (type === 'bark') return { enabled: value.enabled, ...(value.url ? { url: value.url } : {}) };
    if (type === 'telegram') return { enabled: value.enabled, ...(value.botToken ? { botToken: value.botToken } : {}), ...(value.chatId ? { chatId: value.chatId } : {}) };
    return {
      enabled: value.enabled, host: value.host, port: Number(value.port), secure: value.secure,
      from: value.from, to: value.to,
      auth: { ...(value.auth.user ? { user: value.auth.user } : {}), ...(value.auth.pass ? { pass: value.auth.pass } : {}) }
    };
  };
  const saveMonitoring = async event => {
    event.preventDefault(); setSaving('monitoring');
    try { await api('/api/system/monitoring', { method: 'PUT', body: JSON.stringify(monitoringForm) }); notify('检测与告警设置已保存'); await onSaved(); }
    catch (error) { notify(error.message, true); }
    finally { setSaving(''); }
  };
  const saveChannel = async (type, test = false) => {
    setSaving(type);
    try {
      await api(`/api/notifications/${type}`, { method: 'PUT', body: JSON.stringify(channelPayload(type)) });
      if (test) await api(`/api/notifications/test/${type}`, { method: 'POST', body: '{}' });
      notify(test ? '测试通知已发送' : '告警配置已保存');
      await onSaved();
    } catch (error) { notify(error.message, true); }
    finally { setSaving(''); }
  };

  return <div className="grid max-w-4xl grid-cols-[minmax(0,1fr)] gap-6">
    <form onSubmit={saveMonitoring} className="rounded-lg border bg-card p-6 shadow-sm">
      <div className="mb-2 flex items-center gap-2"><Timer className="size-4" /><h2 className="text-base font-semibold">检测与订阅</h2></div>
      <p className="mb-5 text-sm text-muted-foreground">节点状态变化由周期检测触发；订阅按间隔自动重新拉取。</p>
      <div className="grid gap-5 sm:grid-cols-3">
        <label className="grid gap-2 text-sm font-medium">周期（分钟）<Input type="number" min="1" value={monitoringForm.checkIntervalMinutes ?? 5} onChange={e => setMonitoringForm({ ...monitoringForm, checkIntervalMinutes: Number(e.target.value) })} /></label>
        <label className="grid gap-2 text-sm font-medium">超时（秒，最多 10）<Input type="number" min="1" max="10" value={monitoringForm.timeoutSeconds ?? 10} onChange={e => setMonitoringForm({ ...monitoringForm, timeoutSeconds: Number(e.target.value) })} /></label>
        <label className="grid gap-2 text-sm font-medium">失败重试（次，0-3）<Input type="number" min="0" max="3" value={monitoringForm.retryAttempts ?? 1} onChange={e => setMonitoringForm({ ...monitoringForm, retryAttempts: Number(e.target.value) })} /></label>
        <label className="grid gap-2 text-sm font-medium">订阅自动刷新（分钟）<Input type="number" min="1" value={monitoringForm.subscriptionRefreshMinutes ?? 30} onChange={e => setMonitoringForm({ ...monitoringForm, subscriptionRefreshMinutes: Number(e.target.value) })} /></label>
        <label className="flex items-start justify-between gap-4 rounded-md border px-4 py-3 sm:col-span-3"><span className="grid gap-1"><span className="text-sm font-medium">订阅更新后自动删除已不存在的节点</span><span className="text-xs text-muted-foreground">关闭时，订阅里消失的节点保留在列表中并标记“已不在订阅中”，不再检测、不发告警。</span></span><Switch checked={monitoringForm.pruneRemovedNodes === true} onCheckedChange={value => setMonitoringForm({ ...monitoringForm, pruneRemovedNodes: value })} aria-label="订阅更新后自动删除已不存在的节点" /></label>
        <label className="flex items-start justify-between gap-4 rounded-md border px-4 py-3 sm:col-span-3"><span className="grid gap-1"><span className="text-sm font-medium">使用 1-RTT 延迟</span><span className="text-xs text-muted-foreground">只计一次请求往返，不含经代理建连和 TLS 握手，与 mihomo 的 unified-delay（Clash Party 的“使用 1-RTT 延迟测试”）相同口径。关闭时显示含建连的 HTTP 延迟；HTTPS 探测地址还要多一次 TLS 握手，数值会明显偏高。在线判定不受影响。</span></span><Switch checked={monitoringForm.unifiedDelay !== false} onCheckedChange={value => setMonitoringForm({ ...monitoringForm, unifiedDelay: value })} aria-label="使用 1-RTT 延迟" /></label>
        <label className="grid gap-2 text-sm font-medium sm:col-span-3">探测地址（留空使用默认 gstatic generate_204）<Input type="url" placeholder="http://www.gstatic.com/generate_204" value={monitoringForm.customHealthCheckUrl ?? ''} onChange={e => setMonitoringForm({ ...monitoringForm, customHealthCheckUrl: e.target.value })} /></label>
      </div>
      <AlertRules form={monitoringForm} setForm={setMonitoringForm} />
      <Button className="mt-6" type="submit" disabled={Boolean(saving)}>{saving === 'monitoring' ? <LoaderCircle className="animate-spin" /> : <Check />}保存检测与告警设置</Button>
    </form>

    <BackendsSection notify={notify} />
    <SitesSection notify={notify} />
    <UnlockSection notify={notify} onSaved={onSaved} />

    <section className="rounded-lg border bg-card px-6 pt-6 shadow-sm">
      <div className="mb-2 flex items-center gap-2"><Bell className="size-4" /><h2 className="text-base font-semibold">状态告警</h2></div>
      <p className="mb-5 text-sm text-muted-foreground">何时提醒见上方「告警规则」。「保存并测试」会发送一条示例离线告警，可以直接看到实际消息的格式。</p>
      <div className="divide-y border-t">
        <div className="py-6">
          <ChannelHeader icon={Smartphone} name="Bark" detail={channels.bark.urlConfigured ? '推送地址已配置' : 'iPhone 推送'} enabled={channels.bark.enabled} onEnabledChange={enabled => updateChannel('bark', { enabled })} />
          <div className="mt-5 grid gap-4 sm:grid-cols-[1fr_auto] sm:items-end"><label className="grid gap-2 text-sm font-medium">推送地址<Input type="password" autoComplete="off" value={channels.bark.url} onChange={e => updateChannel('bark', { url: e.target.value })} placeholder={channels.bark.urlConfigured ? '已配置，留空则保留' : 'https://api.day.app/你的Key'} /></label><div className="flex gap-2"><Button variant="outline" onClick={() => saveChannel('bark')} disabled={Boolean(saving)}>保存</Button><Button onClick={() => saveChannel('bark', true)} disabled={Boolean(saving) || !channels.bark.enabled}>{saving === 'bark' ? <LoaderCircle className="animate-spin" /> : <Send />}保存并测试</Button></div></div>
        </div>

        <div className="py-6">
          <ChannelHeader icon={Mail} name="邮件" detail={channels.email.auth?.passwordConfigured ? 'SMTP 密码已配置' : 'SMTP 邮件通知'} enabled={channels.email.enabled} onEnabledChange={enabled => updateChannel('email', { enabled })} />
          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">SMTP 服务器<Input value={channels.email.host} onChange={e => updateChannel('email', { host: e.target.value })} placeholder="smtp.example.com" /></label>
            <div className="grid grid-cols-[1fr_auto] gap-3"><label className="grid gap-2 text-sm font-medium">端口<Input type="number" min="1" max="65535" value={channels.email.port} onChange={e => updateChannel('email', { port: Number(e.target.value) })} /></label><label className="flex items-end gap-2 pb-2 text-sm font-medium"><Switch checked={channels.email.secure} onCheckedChange={secure => updateChannel('email', { secure })} />SSL</label></div>
            <label className="grid gap-2 text-sm font-medium">SMTP 账号<Input autoComplete="username" value={channels.email.auth?.user || ''} onChange={e => updateEmailAuth({ user: e.target.value })} placeholder={channels.email.auth?.userConfigured ? '已配置，留空则保留' : 'name@example.com'} /></label>
            <label className="grid gap-2 text-sm font-medium">SMTP 密码<Input type="password" autoComplete="new-password" value={channels.email.auth?.pass || ''} onChange={e => updateEmailAuth({ pass: e.target.value })} placeholder={channels.email.auth?.passwordConfigured ? '已配置，留空则保留' : '应用专用密码'} /></label>
            <label className="grid gap-2 text-sm font-medium">发件人<Input type="email" value={channels.email.from} onChange={e => updateChannel('email', { from: e.target.value })} placeholder="Node Watcher <name@example.com>" /></label>
            <label className="grid gap-2 text-sm font-medium">收件人<Input type="email" value={channels.email.to} onChange={e => updateChannel('email', { to: e.target.value })} placeholder="you@example.com" /></label>
          </div>
          <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => saveChannel('email')} disabled={Boolean(saving)}>保存</Button><Button onClick={() => saveChannel('email', true)} disabled={Boolean(saving) || !channels.email.enabled}>{saving === 'email' ? <LoaderCircle className="animate-spin" /> : <Send />}保存并测试</Button></div>
        </div>

        <div className="py-6">
          <ChannelHeader icon={Send} name="Telegram" detail={channels.telegram.botTokenConfigured ? 'Bot Token 已配置' : '机器人消息'} enabled={channels.telegram.enabled} onEnabledChange={enabled => updateChannel('telegram', { enabled })} />
          <div className="mt-5 grid gap-4 sm:grid-cols-2"><label className="grid gap-2 text-sm font-medium">Bot Token<Input type="password" autoComplete="off" value={channels.telegram.botToken} onChange={e => updateChannel('telegram', { botToken: e.target.value })} placeholder={channels.telegram.botTokenConfigured ? '已配置，留空则保留' : '123456:ABC...'} /></label><label className="grid gap-2 text-sm font-medium">Chat ID<Input value={channels.telegram.chatId} onChange={e => updateChannel('telegram', { chatId: e.target.value })} placeholder={channels.telegram.chatIdConfigured ? '已配置，留空则保留' : '123456789'} /></label></div>
          <div className="mt-4 flex justify-end gap-2"><Button variant="outline" onClick={() => saveChannel('telegram')} disabled={Boolean(saving)}>保存</Button><Button onClick={() => saveChannel('telegram', true)} disabled={Boolean(saving) || !channels.telegram.enabled}>{saving === 'telegram' ? <LoaderCircle className="animate-spin" /> : <Send />}保存并测试</Button></div>
        </div>
      </div>
    </section>

  </div>;
}

function App() {
  const [auth, setAuth] = useState({ loading: true, authenticated: false, authEnabled: true, username: null });
  const [nodes, setNodes] = useState([]);
  const [summary, setSummary] = useState({ total: 0, online: 0, offline: 0, pending: 0 });
  const [subscriptions, setSubscriptions] = useState([]);
  const [imports, setImports] = useState([]);
  const [system, setSystem] = useState({ sourceStatus: [], jobs: {}, engineReady: false, excludedCount: 0, unlock: { columns: [] } });
  const [monitoring, setMonitoring] = useState(null);
  const [notifications, setNotifications] = useState(null);
  const [selected, setSelected] = useState(new Set());
  const [excludedOpen, setExcludedOpen] = useState(false);
  const [deepUseSelected, setDeepUseSelected] = useState(false);
  const [busy, setBusy] = useState('');
  const [view, setView] = useState(() => (VIEWS.some(item => item.id === readStored('nw-view', '')) ? readStored('nw-view', '') : 'nodes'));
  const [message, setMessage] = useState(null);
  const [reportKey, setReportKey] = useState(Date.now());
  const [probes, setProbes] = useState([]);
  const [probeId, setProbeId] = useState(() => readStored('nw-probe', ''));
  const [activeProbe, setActiveProbe] = useState(null);
  const notifyTimer = useRef(null);

  const notify = (text, error = false) => {
    if (notifyTimer.current) clearTimeout(notifyTimer.current);
    setMessage({ text, error });
    notifyTimer.current = setTimeout(() => setMessage(null), 3500);
  };
  const chooseProbe = id => { setProbeId(id); writeStored('nw-probe', id); };
  const chooseView = id => { setView(id); writeStored('nw-view', id); window.scrollTo(0, 0); };
  const load = async (probe = probeId) => {
    const nodeRequest = api(`/api/nodes/public${probe ? `?probe=${encodeURIComponent(probe)}` : ''}`).catch(error => {
      if (error.status === 404 && probe) { chooseProbe(''); return api('/api/nodes/public'); }
      throw error;
    });
    const [nodeData, subData, importData, systemData, configData, notificationData] = await Promise.all([
      nodeRequest, api('/api/subscriptions'), api('/api/imports'), api('/api/system/status'), api('/api/system/config'), api('/api/notifications')
    ]);
    setActiveProbe(nodeData.probe || null); setProbes(systemData.status.probes || []);
    setNodes(nodeData.stats); setSummary(nodeData.summary); setSubscriptions(subData.subscriptions);
    setImports(importData.imports); setSystem(systemData.status); setMonitoring(configData.config.monitoring); setNotifications(notificationData.notifications);
  };
  useEffect(() => {
    let active = true;
    fetch('/api/auth/session').then(async response => {
      const data = await response.json();
      if (active) setAuth({
        loading: false,
        authenticated: response.ok && data.authenticated,
        authEnabled: data.authEnabled !== false,
        username: data.username || null
      });
    }).catch(() => {
      if (active) setAuth(current => ({ ...current, loading: false, authenticated: false }));
    });
    const handleRequired = () => setAuth(current => ({ ...current, loading: false, authenticated: false, username: null }));
    window.addEventListener('auth-required', handleRequired);
    return () => { active = false; window.removeEventListener('auth-required', handleRequired); };
  }, []);
  useEffect(() => {
    if (auth.authenticated) load(probeId).catch(error => notify(error.message, true));
  }, [auth.authenticated, probeId]);
  const jobRunning = system.jobs?.media?.status === 'running' || system.jobs?.health?.status === 'running';
  useEffect(() => {
    if (!auth.authenticated) return undefined;
    const timer = setInterval(() => load(probeId).catch(() => {}), jobRunning ? 2500 : 12000);
    return () => clearInterval(timer);
  }, [auth.authenticated, jobRunning, probeId]);

  const oneRtt = monitoring?.unifiedDelay !== false;
  const mediaJob = system.jobs?.media;
  const healthJob = system.jobs?.health;
  const lastCheck = nodes.map(item => item.lastCheck).filter(Boolean).sort().at(-1);

  const healthCheck = async () => {
    setBusy('health');
    try {
      const payload = selected.size > 0 ? { nodeIds: [...selected], probeId: activeProbe?.id || null } : {};
      await api('/api/nodes/check', { method: 'POST', body: JSON.stringify(payload) });
      await load();
      notify(selected.size > 0 ? `已完成 ${selected.size} 个节点的延迟检测` : '连通性检测完成');
    } catch (error) {
      notify(error.message, true);
    } finally {
      setBusy('');
    }
  };
  const mediaCheck = async () => { setBusy('media'); try { await api('/api/nodes/media-check', { method: 'POST', body: JSON.stringify({ nodeIds: [], probeId: activeProbe?.id || null }) }); await load(); notify('已开始检测全部节点的解锁情况'); } catch (error) { notify(error.message, true); } finally { setBusy(''); } };
  const exclude = async node => {
    if (!confirm(`排除节点“${node.name}”？（可在已排除列表中随时恢复）`)) return;
    try {
      await api(`/api/nodes/${node.id}`, { method: 'DELETE' });
      setSelected(current => { const next = new Set(current); next.delete(node.id); return next; });
      await load();
      notify(`已排除“${node.name}”`);
    } catch (error) { notify(error.message, true); }
  };
  const batchExclude = async () => {
    if (!selected.size || !confirm(`排除选中的 ${selected.size} 个节点？（可在已排除列表中随时恢复）`)) return;
    setBusy('exclude');
    try {
      const count = selected.size;
      await api('/api/nodes/batch-exclude', { method: 'POST', body: JSON.stringify({ nodeIds: [...selected] }) });
      setSelected(new Set());
      await load();
      notify(`已排除 ${count} 个节点`);
    } catch (error) { notify(error.message, true); }
    finally { setBusy(''); }
  };
  const logout = async () => {
    try { await api('/api/auth/logout', { method: 'POST', body: '{}' }); } catch {}
    setAuth(current => ({ ...current, authenticated: false, username: null }));
    setNodes([]);
    setSelected(new Set());
  };

  if (auth.loading) return <div className="flex min-h-screen items-center justify-center"><LoaderCircle className="size-6 animate-spin text-muted-foreground" /></div>;
  if (!auth.authenticated) return <LoginView onAuthenticated={username => setAuth(current => ({ ...current, authenticated: true, username }))} />;

  const current = VIEWS.find(item => item.id === view) || VIEWS[0];
  const mediaRunning = mediaJob?.status === 'running';
  const healthRunning = healthJob?.status === 'running';
  const pages = {
    nodes: <>
      <LatencyPage nodes={nodes} summary={summary} probes={probes} activeProbe={activeProbe} onProbeChange={chooseProbe} oneRtt={oneRtt}
        interval={monitoring?.checkIntervalMinutes ?? 5} selected={selected} setSelected={setSelected} busy={busy} healthJob={healthJob}
        onHealthCheck={healthCheck} onExclude={exclude} onBatchExclude={batchExclude} onDeepTest={() => { setDeepUseSelected(true); chooseView('deep'); }}
        excludedCount={system.excludedCount} onShowExcluded={() => setExcludedOpen(true)} lastCheck={lastCheck} notify={notify} />
      <ExcludedNodesDialog open={excludedOpen} onClose={() => setExcludedOpen(false)} onRestored={load} notify={notify} />
    </>,
    sources: <SourcesView subscriptions={subscriptions} imports={imports} sourceStatus={(system.sourceStatus || []).filter(Boolean)} globalRefresh={monitoring?.subscriptionRefreshMinutes ?? 30} reload={load} notify={notify} />,
    deep: <><PageHeader title="深度测试" description="在 miaospeed 后端上跑延迟、测速、拓扑或解锁测试，生成可分享的 PNG 报告。" /><DeepTestView subscriptions={subscriptions} imports={imports} nodes={nodes} selectedIds={selected} defaultUseSelected={deepUseSelected} onConsumedSelected={() => setDeepUseSelected(false)} oneRtt={oneRtt} onOpenSettings={() => chooseView('settings')} notify={notify} /></>,
    report: <>
      <PageHeader title="检测报告" description={`全部节点的延迟与解锁矩阵，用于出图分享${activeProbe && probes.length > 1 ? ` · ${activeProbe.name}` : ''}`} actions={<>
        {probes.filter(item => item.enabled).length > 1 && <Select aria-label="探针" className="min-w-36" value={activeProbe?.id || ''} onChange={chooseProbe}>{probes.filter(item => item.enabled).map(item => <option key={item.id} value={item.id}>{item.name}{!item.online ? '（离线）' : ''}</option>)}</Select>}
        <Button onClick={mediaCheck} disabled={Boolean(busy) || mediaRunning}>{busy === 'media' || mediaRunning ? <LoaderCircle className="animate-spin" /> : <Play />}检测解锁</Button>
      </>} />
      {mediaRunning && <div className="mb-5 rounded-lg border bg-card p-4 shadow-sm"><div className="flex items-center justify-between text-sm"><span className="flex min-w-0 items-center gap-2"><LoaderCircle className="size-4 shrink-0 animate-spin" /><span className="truncate">正在检测解锁：{mediaJob.currentNode || '节点'}（完成后报告自动更新）</span></span><span className="ml-4 shrink-0 font-mono text-xs">{mediaJob.completed}/{mediaJob.total}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-zinc-200"><div className="h-full bg-zinc-800 transition-all" style={{ width: `${mediaJob.total ? mediaJob.completed / mediaJob.total * 100 : 0}%` }} /></div></div>}
      <ReportViewer src={`/api/reports/latest.png?t=${reportKey}-${mediaJob?.finishedAt || ''}${activeProbe ? `&probe=${encodeURIComponent(activeProbe.id)}` : ''}`}
        downloadHref={`/api/reports/latest.png?download=1${activeProbe ? `&probe=${encodeURIComponent(activeProbe.id)}` : ''}`}
        alt="节点检测报告" onReload={() => setReportKey(Date.now())}
        toolbar={<div className="min-w-0 text-xs text-muted-foreground">{nodes.filter(item => !item.node.retired).length} 个节点 · 解锁项目在「设置 → 解锁检测」中选择{system.unlock?.scheduleHours ? `，每 ${system.unlock.scheduleHours} 小时自动检测` : ''}</div>} />
    </>,
    logs: <LogsView notify={notify} />,
    settings: <><PageHeader title="设置" description="检测周期、miaospeed 后端、解锁检测与告警通知。" /><SettingsView config={monitoring} notifications={notifications} onSaved={load} notify={notify} /></>
  };

  return <TooltipProvider><div className="min-h-screen lg:pl-60">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r bg-card lg:flex">
      <Brand />
      <nav className="grid gap-0.5 px-3 py-2">{VIEWS.map(item => <NavButton key={item.id} item={item} active={view === item.id} onClick={() => chooseView(item.id)} />)}</nav>
      <div className="mt-auto grid gap-4 border-t px-5 py-4">
        <ProbeList probes={probes} />
        {auth.authEnabled && <div className="flex items-center justify-between gap-2"><span className="truncate text-sm text-muted-foreground">{auth.username || '管理员'}</span><Button size="sm" variant="outline" onClick={logout}><LogOut />退出登录</Button></div>}
      </div>
    </aside>
    <header className="sticky top-0 z-30 border-b bg-card lg:hidden">
      <div className="flex h-14 items-center justify-between gap-3 pr-4"><Brand compact />{auth.authEnabled && <Button size="sm" variant="outline" onClick={logout}><LogOut />退出登录</Button>}</div>
      <nav className="flex gap-1 overflow-x-auto px-3 pb-2">{VIEWS.map(item => <NavButton key={item.id} item={item} active={view === item.id} onClick={() => chooseView(item.id)} />)}</nav>
    </header>
    <main className="mx-auto max-w-[1600px] px-4 py-6 sm:px-8 sm:py-8">
      {message && <div role="status" className={`fixed bottom-4 right-4 z-50 flex max-w-sm items-center gap-2 rounded-lg border px-4 py-3 text-sm shadow-lg ${message.error ? 'border-red-200 bg-red-50 text-red-800' : 'bg-card'}`}>{message.error ? <X className="size-4 shrink-0" /> : <Check className="size-4 shrink-0 text-emerald-600" />}{message.text}</div>}
      <div key={current.id}>{pages[current.id]}</div>
    </main>
  </div></TooltipProvider>;
}

const VIEWS = [
  { id: 'nodes', label: '延迟监控', icon: Activity },
  { id: 'sources', label: '来源', icon: Globe2 },
  { id: 'deep', label: '深度测试', icon: Zap },
  { id: 'report', label: '检测报告', icon: FileImage },
  { id: 'logs', label: '日志', icon: ScrollText },
  { id: 'settings', label: '设置', icon: Settings2 }
];

function Brand({ compact = false }) {
  return <div className={`flex items-center gap-2.5 ${compact ? 'px-4' : 'h-16 px-5'}`}>
    <div className="flex size-8 items-center justify-center rounded-md bg-foreground text-background"><Activity className="size-4" /></div>
    <span className="text-sm font-semibold">Node Watcher</span>
  </div>;
}

function NavButton({ item, active, onClick }) {
  const Icon = item.icon;
  return <button type="button" onClick={onClick} aria-current={active ? 'page' : undefined}
    className={`flex h-9 shrink-0 items-center gap-2.5 rounded-md px-3 text-sm transition-colors ${active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'}`}>
    <Icon className="size-4" />{item.label}
  </button>;
}

// miaospeed backends and whether they are connected, at the bottom of the sidebar.
function ProbeList({ probes }) {
  const enabled = probes.filter(item => item.enabled);
  return <div className="grid gap-2">
    <div className="text-xs font-medium text-muted-foreground">miaospeed 后端</div>
    {enabled.length === 0 && <div className="text-sm text-muted-foreground">未配置</div>}
    {enabled.map(probe => <div key={probe.id} className="flex items-center justify-between gap-2 text-sm">
      <span className="flex min-w-0 items-center gap-2"><span className={`size-2 shrink-0 rounded-full ${probe.online ? 'bg-emerald-500' : 'bg-red-500'}`} /><span className="truncate">{probe.name}</span></span>
      <span className="shrink-0 text-xs text-muted-foreground">{probe.online ? '在线' : '离线'}</span>
    </div>)}
  </div>;
}


createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
