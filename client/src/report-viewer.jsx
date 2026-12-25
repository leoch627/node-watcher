// Shows a result picture: as wide as its box by default, real size on demand, and full screen.
// Pictures are rendered at 2x (X-Image-Scale), so 1:1 means half the pixels.
import { useEffect, useRef, useState } from 'react';
import { Download, ExternalLink, LoaderCircle, Maximize2, RefreshCw, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/lib/shared';

function useReportImage(src, attempt) {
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
  }, [src, attempt]);
  return state;
}

const MODES = [['fit', '适应宽度'], ['actual', '原始大小']];

function Picture({ image, mode, alt, natural, onLoad, className = '' }) {
  const style = mode === 'actual' && natural ? { width: natural.width / image.scale, maxWidth: 'none' }
    : natural ? { width: '100%', maxWidth: natural.width / image.scale * 1.25 } : { width: '100%' };
  return <img src={image.url} alt={alt} onLoad={onLoad} style={style} className={`mx-auto block h-auto ${className}`} />;
}

// toolbar: title or controls on the left. controls: extra choices such as sorting. children: a row under the toolbar.
export function ReportViewer({ src, downloadHref, alt = '报告', toolbar = null, controls = null, children = null, onReload }) {
  const [attempt, setAttempt] = useState(0);
  const image = useReportImage(src, attempt);
  const [mode, setMode] = useState('fit');
  const [natural, setNatural] = useState(null);
  const [full, setFull] = useState(false);
  const onLoad = event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight });
  return <section className="min-w-0 overflow-hidden rounded-md border bg-card">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 border-b px-3 py-1.5">
      <div className="flex min-w-0 flex-wrap items-center gap-2">{toolbar}</div>
      <div className="flex flex-wrap items-center gap-1.5">
        {controls}
        <Segmented size="sm" value={mode} onChange={setMode} options={MODES} />
        {onReload && <Button size="sm" variant="outline" onClick={onReload} disabled={image.loading}><RefreshCw />重新生成</Button>}
        <Button size="sm" variant="outline" onClick={() => setFull(true)} disabled={!image.url}><Maximize2 />全屏</Button>
        <Button size="sm" variant="outline" asChild><a href={downloadHref} download><Download />下载 PNG</a></Button>
      </div>
    </div>
    {children}
    <div className={`relative ${mode === 'actual' ? 'max-h-[80vh] overflow-auto' : ''} bg-muted/30 p-2`}>
      {image.error ? <div className="flex flex-wrap items-center justify-center gap-3 px-3 py-8 text-xs"><span className="break-all text-red-700">{image.error}</span><Button size="sm" variant="outline" onClick={() => setAttempt(value => value + 1)}>重试</Button></div>
        : !image.url ? <div className="flex h-40 items-center justify-center gap-2 text-xs text-muted-foreground"><LoaderCircle className="size-4 animate-spin" />生成中</div>
          : <button type="button" className={`block w-full ${mode === 'fit' ? 'cursor-zoom-in' : 'cursor-default'}`} onClick={() => mode === 'fit' && setFull(true)} aria-label="查看大图">
            <Picture image={image} mode={mode} alt={alt} natural={natural} onLoad={onLoad} className={image.loading ? 'opacity-50' : ''} />
          </button>}
      {image.loading && image.url && <div className="absolute right-3 top-3 flex items-center gap-2 rounded-md bg-background/90 px-2 py-1 text-xs shadow"><LoaderCircle className="size-3.5 animate-spin" />生成中</div>}
    </div>
    {full && image.url && <FullScreen image={image} alt={alt} downloadHref={downloadHref} onClose={() => setFull(false)} />}
  </section>;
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
      <span className="mr-auto max-w-full truncate text-sm text-zinc-300">{alt}</span>
      <div className="inline-flex rounded-md bg-white/10 p-0.5">{FULL_MODES.map(([key, label]) => <button key={key} type="button" onClick={() => setMode(key)} className={`h-7 rounded px-2.5 text-xs ${mode === key ? 'bg-white text-zinc-900' : 'text-zinc-300 hover:text-white'}`}>{label}</button>)}</div>
      <a href={downloadHref} download className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/10"><Download className="size-4" />下载 PNG</a>
      <a href={image.url} target="_blank" rel="noreferrer" className="hidden h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/10 sm:inline-flex"><ExternalLink className="size-4" />新标签页</a>
      <button type="button" onClick={onClose} className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-zinc-200 hover:bg-white/10" aria-label="退出全屏"><X className="size-4" />退出</button>
    </div>
    <div className={`min-h-0 flex-1 overflow-auto px-2 pb-4 sm:px-6 ${mode === 'screen' ? 'flex items-center justify-center' : ''}`} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
      <img src={image.url} alt={alt} onLoad={event => setNatural({ width: event.currentTarget.naturalWidth, height: event.currentTarget.naturalHeight })} style={style} className="mx-auto block h-auto rounded bg-white" />
    </div>
  </div>;
}
