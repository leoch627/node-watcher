// Shows a generated PNG report so it always fits the screen: fit-to-width by default, 1:1 on demand,
// and a full-screen view. Reports are rendered at 2x (X-Image-Scale), so 1:1 means half the pixels.
import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, LoaderCircle, Maximize2, Minimize2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/lib/shared';

function useReportImage(src) {
  const [state, setState] = useState({ url: null, scale: 2, error: '', loading: true });
  useEffect(() => {
    if (!src) return undefined;
    let url = null;
    const controller = new AbortController();
    setState(current => ({ ...current, loading: true, error: '' }));
    fetch(src, { signal: controller.signal })
      .then(async response => {
        if (!response.ok) {
          let message = `HTTP ${response.status}`;
          try { message = (await response.json()).error || message; } catch { /* not JSON */ }
          throw new Error(message);
        }
        const scale = Number(response.headers.get('X-Image-Scale')) || 2;
        url = URL.createObjectURL(await response.blob());
        setState({ url, scale, error: '', loading: false });
      })
      .catch(error => { if (error.name !== 'AbortError') setState({ url: null, scale: 2, error: error.message, loading: false }); });
    return () => { controller.abort(); if (url) URL.revokeObjectURL(url); };
  }, [src]);
  return state;
}

const MODES = [['fit', '适应宽度'], ['actual', '原始大小']];

function Picture({ image, mode, alt, natural, onLoad, className = '' }) {
  const style = mode === 'actual' && natural ? { width: natural.width / image.scale, maxWidth: 'none' }
    : natural ? { width: '100%', maxWidth: natural.width / image.scale * 1.25 } : { width: '100%' };
  return <img src={image.url} alt={alt} onLoad={onLoad} style={style} className={`mx-auto block h-auto ${className}`} />;
}

export function ReportViewer({ src, downloadHref, alt = '报告', toolbar = null, emptyHint = null, onReload }) {
  const image = useReportImage(src);
  const [mode, setMode] = useState('fit');
  const [natural, setNatural] = useState(null);
  const [full, setFull] = useState(false);
  const onLoad = event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
  return <div className="overflow-hidden rounded-lg border bg-card shadow-sm">
    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2 lg:flex-nowrap">
      <div className="min-w-0 flex-1">{toolbar}</div>
      <div className="ml-auto flex shrink-0 flex-wrap items-center gap-2">
        <Segmented size="sm" value={mode} onChange={setMode} options={MODES} />
        {onReload && <Button size="sm" variant="ghost" onClick={onReload} disabled={image.loading}><RefreshCw />重新生成</Button>}
        <Button size="sm" variant="ghost" onClick={() => setFull(true)} disabled={!image.url}><Maximize2 />全屏</Button>
        <Button size="sm" variant="outline" asChild><a href={downloadHref} download><Download />下载 PNG</a></Button>
      </div>
    </div>
    <div className={`relative ${mode === 'actual' ? 'max-h-[80vh] overflow-auto' : ''} bg-[repeating-conic-gradient(#fafafa_0%_25%,#ffffff_0%_50%)] bg-[length:16px_16px] p-2 sm:p-4`}>
      {image.error ? <div className="grid place-items-center gap-2 py-16 text-center text-sm"><span className="text-red-700">报告生成失败：{image.error}</span>{emptyHint}</div>
        : !image.url ? <div className="flex h-64 items-center justify-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />正在生成报告…</div>
          : <button type="button" className={`block w-full ${mode === 'fit' ? 'cursor-zoom-in' : 'cursor-default'}`} onClick={() => mode === 'fit' && setFull(true)} aria-label="全屏查看">
            <Picture image={image} mode={mode} alt={alt} natural={natural} onLoad={onLoad} className={`rounded shadow-sm ring-1 ring-black/5 ${image.loading ? 'opacity-50' : ''}`} />
          </button>}
      {image.loading && image.url && <div className="absolute right-3 top-3 flex items-center gap-2 rounded-md bg-background/90 px-2 py-1 text-xs shadow"><LoaderCircle className="size-3.5 animate-spin" />更新中</div>}
    </div>
    {full && image.url && <FullScreen image={image} alt={alt} downloadHref={downloadHref} onClose={() => setFull(false)} />}
  </div>;
}

const FULL_MODES = [['screen', '适应屏幕'], ['width', '适应宽度'], ['actual', '原始大小']];

function FullScreen({ image, alt, downloadHref, onClose }) {
  const ref = useRef(null);
  const [mode, setMode] = useState('width');
  const [natural, setNatural] = useState(null);
  useEffect(() => {
    const element = ref.current;
    // Real full screen where the browser allows it (not iOS Safari); the fixed overlay covers the rest.
    element?.requestFullscreen?.().catch(() => {});
    const onKey = event => { if (event.key === 'Escape') onClose(); };
    const onChange = () => { if (!document.fullscreenElement) onClose(); };
    window.addEventListener('keydown', onKey);
    document.addEventListener('fullscreenchange', onChange);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('fullscreenchange', onChange);
      document.body.style.overflow = '';
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);
  const css = natural ? natural.width / image.scale : null;
  const style = mode === 'screen' ? { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' }
    : mode === 'width' ? { width: '100%', maxWidth: css ? css * 1.5 : undefined }
      : { width: css || undefined, maxWidth: 'none' };
  return <div ref={ref} className="fixed inset-0 z-[60] flex flex-col bg-zinc-950 text-white" role="dialog" aria-modal="true" aria-label={alt}>
    <div className="flex flex-wrap items-center gap-2 px-3 py-2 sm:px-4">
      <span className="mr-auto truncate text-sm text-zinc-300">{alt}</span>
      <div className="inline-flex rounded-md bg-white/10 p-0.5">{FULL_MODES.map(([key, label]) => <button key={key} type="button" onClick={() => setMode(key)} className={`h-7 rounded px-2.5 text-xs ${mode === key ? 'bg-white text-zinc-900' : 'text-zinc-300 hover:text-white'}`}>{label}</button>)}</div>
      <a href={downloadHref} download className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/10"><Download className="size-4" />下载</a>
      <a href={image.url} target="_blank" rel="noreferrer" className="hidden h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/10 sm:inline-flex"><ExternalLink className="size-4" />新标签页</a>
      <button type="button" onClick={onClose} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/10" aria-label="退出全屏"><Minimize2 className="size-4" /><span className="hidden sm:inline">退出</span><X className="size-4 sm:hidden" /></button>
    </div>
    <div className={`min-h-0 flex-1 overflow-auto px-2 pb-4 sm:px-6 ${mode === 'screen' ? 'flex items-center justify-center' : ''}`} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <img src={image.url} alt={alt} onLoad={event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={style} className="mx-auto block h-auto rounded bg-white" />
    </div>
  </div>;
}
