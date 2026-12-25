// Second step of adding a testing place: the command to run on that machine, and whether it connected.
import { useRef, useState } from 'react';
import { Check, CircleCheck, Copy, LoaderCircle, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Advanced, Callout, Field } from '@/lib/ui';
import { CopyField, copyText } from '@/lib/copy-field';
import { Select } from '@/lib/shared';

const isLoopback = url => { try { return /^(localhost|127\.|\[::1\])/.test(new URL(url).hostname); } catch { return false; } };

export function PlaceInstall({ info, again, online, onCopied, onClose, notify }) {
  const [source, setSource] = useState('panel');
  const [copied, setCopied] = useState(false);
  const box = useRef(null);
  const github = source === 'github';
  const command = github ? info.scriptGithub : info.script;
  const copy = async () => {
    if (await copyText(command, box.current)) { setCopied(true); onCopied(); } else notify('复制失败，请手动选中文字复制', true);
  };
  return <div className="grid min-w-0 gap-4">
    <DialogHeader className="pr-6"><DialogTitle>{again ? `重新安装「${info.backend.name}」` : '添加检测点（第 2 步，共 2 步）'}</DialogTitle><DialogDescription>在那台机器上用 root 运行这一条命令</DialogDescription></DialogHeader>
    <pre ref={box} className="max-h-32 overflow-auto whitespace-pre-wrap break-all rounded-lg border bg-muted/40 p-3 font-mono text-xs">{command}</pre>
    <Button type="button" className="h-11 w-full text-base" onClick={copy}>{copied ? <Check /> : <Copy />}{copied ? '已复制，去那台机器上粘贴运行' : '复制命令'}</Button>
    <div role="status">{online
      ? <Callout tone="good" icon={CircleCheck} title="已连上，可以关掉了" />
      : <div className="flex items-center gap-3 rounded-xl border px-4 py-3 text-sm"><LoaderCircle className="size-5 shrink-0 animate-spin text-muted-foreground" />等它连上来…</div>}</div>
    <div className="grid gap-1.5 text-xs leading-5">
      <p className="text-muted-foreground">命令只显示这一次，关掉就看不到了。</p>
      {isLoopback(info.url) && <p className="flex gap-1.5 text-red-700"><TriangleAlert className="mt-0.5 size-4 shrink-0" />你是用 localhost 打开面板的，别的机器连不上。请换成域名或 IP 打开面板，再重新生成命令。</p>}
      {info.secure === false && <p className="flex gap-1.5 text-red-700"><TriangleAlert className="mt-0.5 size-4 shrink-0" />面板没有用 https，节点密码在路上可能被偷看，只建议在自己的局域网里用。</p>}
    </div>
    <Advanced title="其他安装方式" className="-mx-6">
      <div className="grid gap-4 px-6 py-4">
        <Field label="安装脚本从哪里下载"><Select value={source} onChange={value => { setSource(value); setCopied(false); }}>
          <option value="panel">本面板（推荐，下载失败才用 GitHub）</option><option value="github">GitHub（国内机器自动走镜像）</option>
        </Select></Field>
        <CopyField label="不用 Docker（树莓派、小内存机器，用 root 运行）" value={github ? info.scriptBinaryGithub : info.scriptBinary} notify={notify} />
        <CopyField label="直接用 Docker（机器上已经装好 Docker）" value={info.docker} notify={notify} />
        <CopyField label="Linux / macOS 程序（先自己下载 miaospeed）" value={info.binary} notify={notify} />
        <CopyField label="Windows 程序（先自己下载 miaospeed）" value={info.windows} notify={notify} />
        {info.secure === false && <p className="text-xs leading-5 text-muted-foreground">面板有 https 域名的话，用域名打开面板再生成命令，或给面板设置 MIAOSPEED_PUBLIC_URL=wss://你的域名。</p>}
      </div>
    </Advanced>
    <Button type="button" variant={online ? 'default' : 'outline'} className="sm:justify-self-end" onClick={onClose}>{online ? '完成' : '关闭'}</Button>
  </div>;
}
