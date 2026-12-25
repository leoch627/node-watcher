import { useRef, useState } from 'react';
import { Activity, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/lib/ui';
import { api } from '@/lib/shared';
import { humanError } from '@/pages/subscriptions';

export function LoginView({ onAuthenticated }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const passwordInput = useRef(null);
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: username.trim(), password }) });
      onAuthenticated(data.username || username);
    } catch (submitError) {
      setError(humanError(submitError.message));
      passwordInput.current?.select();
    } finally {
      setBusy(false);
    }
  };

  // 16px inputs: iOS zooms the page into anything smaller.
  return <div className="flex min-h-dvh items-start justify-center px-5 pt-[14vh] pb-10">
    <main className="w-full max-w-sm">
      <div className="mb-6 flex flex-col items-center gap-3">
        <div className="flex size-12 items-center justify-center rounded-xl bg-foreground text-background"><Activity className="size-6" /></div>
        <h1 className="text-xl font-semibold">Node Watcher</h1>
      </div>
      <form onSubmit={submit} className="grid gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <Field label="用户名"><Input className="h-11 text-base" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={event => setUsername(event.target.value)} required /></Field>
        <div className="relative">
          <Field label="密码"><Input ref={passwordInput} className="h-11 pr-11 text-base" type={visible ? 'text' : 'password'} autoFocus autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={password} onChange={event => { setPassword(event.target.value); setError(''); }} aria-invalid={Boolean(error)} required /></Field>
          <button type="button" onClick={() => setVisible(!visible)} aria-label={visible ? '隐藏' : '显示'} className="absolute bottom-0 right-0 flex size-11 items-center justify-center text-muted-foreground hover:text-foreground">{visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
        </div>
        {error && <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>}
        <Button className="mt-1 h-11 w-full text-base" disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}登录</Button>
      </form>
    </main>
  </div>;
}
