import { useRef, useState } from 'react';
import { Activity, Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Field } from '@/lib/ui';
import { api } from '@/lib/shared';

// Fixed codes of a failed SSO login (/?sso_error=...); anything else in the address is ignored.
const SSO_ERRORS = new Map([
  ['state', 'SSO 登录已过期，请重试'],
  ['denied', 'SSO 登录被拒绝'],
  ['user', '该账号无权访问此面板'],
  ['provider', 'SSO 服务暂时不可用，请使用密码登录'],
  ['invalid', 'SSO 登录校验失败，请重试']
]);

// Read once and removed from the address, so a reload does not show it again.
const ssoError = (() => {
  const url = new URL(window.location.href);
  const code = url.searchParams.get('sso_error');
  if (code === null) return '';
  url.searchParams.delete('sso_error');
  window.history.replaceState(null, '', url);
  return SSO_ERRORS.get(code) || '';
})();

export function LoginView({ oidc, onAuthenticated }) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(ssoError);
  const [passwordError, setPasswordError] = useState(false);
  const passwordInput = useRef(null);
  const submit = async event => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setPasswordError(false);
    try {
      const data = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: username.trim(), password }) });
      onAuthenticated(data.username || username);
    } catch (submitError) {
      setError(submitError.message);
      setPasswordError(true);
      passwordInput.current?.select();
    } finally {
      setBusy(false);
    }
  };

  // 16px inputs on phones: iOS zooms the page into anything smaller.
  return <div className="flex min-h-dvh items-start justify-center px-4 pt-[16vh] pb-8">
    <main className="w-full max-w-xs">
      <form onSubmit={submit} className="grid gap-3 rounded-md border bg-card p-4">
        <h1 className="flex items-center gap-2 text-sm font-semibold"><Activity className="size-4" />Node Watcher</h1>
        <Field label="用户名"><Input className="max-sm:text-base" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={username} onChange={event => setUsername(event.target.value)} required /></Field>
        <div className="relative">
          <Field label="密码"><Input ref={passwordInput} className="pr-9 max-sm:text-base" type={visible ? 'text' : 'password'} autoFocus autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false}
            value={password} onChange={event => { setPassword(event.target.value); setError(''); setPasswordError(false); }} aria-invalid={passwordError} required /></Field>
          <button type="button" onClick={() => setVisible(!visible)} title={visible ? '隐藏密码' : '显示密码'} aria-label={visible ? '隐藏' : '显示'} className="absolute bottom-0 right-0 flex size-8 items-center justify-center text-muted-foreground hover:text-foreground">{visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button>
        </div>
        {error && <p role="alert" className="break-words text-xs text-red-700">{error}</p>}
        <Button className="w-full" disabled={busy}>{busy && <LoaderCircle className="animate-spin" />}登录</Button>
        {oidc && <Button asChild variant="outline" className="w-full"><a href="/api/auth/oidc/login">SSO 登录</a></Button>}
      </form>
    </main>
  </div>;
}
