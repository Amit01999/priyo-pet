import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useLocation, useNavigate, Navigate } from 'react-router-dom';
import { Loader2, LogIn, PawPrint } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Form, FormControl, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/form';
import { useAdminAuth } from '@/contexts/AdminAuthContext';
import { adminSession, getApiErrorMessage } from '@/lib/api/client';
import { StaffFactorRequired } from '@/lib/api/sessionClient';
import { parseStaffCode, type StaffCodeKind } from '@/lib/staffMfa';
import logo from '../../../public/logo1.png';

type LoginValues = {email:string;password:string};
const localeKey='priyopet:staff-login-locale';
const initialLocale=()=>{
  try { return localStorage.getItem(localeKey)==='bn-BD'?'bn-BD':'en-BD'; }
  catch { return 'en-BD'; }
};

const AdminLogin = () => {
  const { admin, isLoading, login } = useAdminAuth();
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [factor, setFactor] = useState<StaffFactorRequired['factor'] | null>(null);
  const [code, setCode] = useState('');
  const [codeKind, setCodeKind] = useState<StaffCodeKind>('totp');
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [locale,setLocale]=useState<'bn-BD'|'en-BD'>(initialLocale);
  const t=(en:string,bn:string)=>locale==='bn-BD'?bn:en;
  const navigate = useNavigate();
  const location = useLocation();

  const form = useForm<LoginValues>({
    resolver: zodResolver(z.object({
      email:z.string().trim().email(t('Enter a valid email address','সঠিক ইমেইল ঠিকানা লিখুন')),
      password:z.string().min(1,t('Password is required','পাসওয়ার্ড লিখুন')),
    })),
    defaultValues: { email: '', password: '' },
  });

  if (!isLoading && admin) {
    const redirectTo = (location.state as { from?: Location })?.from?.pathname ?? '/admin';
    return <Navigate to={redirectTo} replace />;
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setSubmitting(true);
    setError(null);
    try {
      await login(values.email, values.password);
      navigate('/admin', { replace: true });
    } catch (err) {
      if (err instanceof StaffFactorRequired) {
        setFactor(err.factor);
        setCodeKind('totp');
        setCode('');
        form.resetField('password');
      } else setError(locale==='en-BD'?getApiErrorMessage(err,'Could not sign in'):
        'সাইন ইন করা যায়নি। ইমেইল, পাসওয়ার্ড ও ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।');
    } finally {
      setSubmitting(false);
    }
  });

  async function verifyFactor(event: React.FormEvent) {
    event.preventDefault();
    if (!factor || submitting) return;
    const kind = factor.kind === 'enrollment' ? 'totp' : codeKind;
    const proof = parseStaffCode(kind, code);
    if (!proof) {
      setError(kind === 'totp'
        ? t('Enter the six-digit code shown in your authenticator app. Add a setup key inside the app to generate the code.',
          'অথেন্টিকেটর অ্যাপের ছয় সংখ্যার কোড দিন। কোড পেতে সেটআপ কীটি অ্যাপের ভেতরে যোগ করুন।')
        : t('Enter a saved one-time recovery code.','সংরক্ষিত একবার ব্যবহারযোগ্য রিকভারি কোড দিন।'));
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (factor.kind === 'challenge') {
        await adminSession.authenticate('mfa/challenge', { token: factor.challengeToken, kind, code: proof });
        navigate('/admin', { replace: true });
      } else {
        setRecoveryCodes(await adminSession.confirmEnrollment({ id: factor.id, token: factor.enrollmentToken, code: proof }));
        setFactor(null);
      }
      setCode('');
    } catch {
      setCode('');
      setError(kind === 'totp'
        ? t('Verification failed. Wait for a fresh code, then try again. If this sign-in has expired, select Start over.',
          'যাচাই হয়নি। নতুন কোড এলে আবার চেষ্টা করুন। সাইন ইন করার সময় শেষ হলে আবার শুরু করুন।')
        : t('Verification failed. Use a saved, unused recovery code. If this sign-in has expired, select Start over.',
          'যাচাই হয়নি। সংরক্ষিত অব্যবহৃত রিকভারি কোড দিন। সাইন ইন করার সময় শেষ হলে আবার শুরু করুন।'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div lang={locale} className="min-h-screen flex items-center justify-center bg-[#EFFDF0] px-4 relative overflow-hidden">
      <div className="absolute -top-24 -left-24 w-72 h-72 bg-[#1a3d1a]/[0.05] rounded-full blur-3xl" />
      <div className="absolute -bottom-24 -right-24 w-72 h-72 bg-[#E86A10]/[0.08] rounded-full blur-3xl" />

      <div className="relative w-full max-w-md bg-white rounded-[28px] border border-[#1a3d1a]/[0.06] shadow-[0_25px_60px_-20px_rgba(26,61,26,0.25)] p-8 animate-fade-in">
        <div className="flex flex-col items-center mb-7">
          <img src={logo} alt="PriyoPet" className="h-12 w-auto mb-4" />
          <div className="flex items-center gap-2 text-[#1a3d1a] font-poppins font-bold text-xl">
            <span className="w-7 h-7 rounded-lg bg-[#E86A10] flex items-center justify-center">
              <PawPrint className="w-4 h-4 text-white" />
            </span>
            {t('Admin Panel','কর্মীদের সাইন ইন')}
          </div>
          <select className="mt-3 rounded-md border px-2 py-1 text-sm" aria-label={t('Sign-in language','সাইন ইনের ভাষা')}
            value={locale} onChange={event=>{
              const language=event.target.value==='bn-BD'?'bn-BD':'en-BD';
              setLocale(language);setError(null);form.clearErrors();
              try{localStorage.setItem(localeKey,language);}catch{ /* The current page can still switch languages. */ }
            }}>
            <option value="en-BD" lang="en">English</option><option value="bn-BD" lang="bn">বাংলা</option>
          </select>
        </div>

        {recoveryCodes.length > 0 ? (
          <div className="space-y-4">
            <p>{t('Save these one-use recovery codes before signing in again.','আবার সাইন ইন করার আগে একবার ব্যবহারযোগ্য রিকভারি কোডগুলো সংরক্ষণ করুন।')}</p>
            <ul className="space-y-1 text-xs break-all">{recoveryCodes.map(value => <li key={value}><code>{value}</code></li>)}</ul>
            <Button onClick={() => setRecoveryCodes([])}>{t('Continue to sign in','সাইন ইন করুন')}</Button>
          </div>
        ) : factor ? (
          <form onSubmit={verifyFactor} className="space-y-4">
            {factor.kind === 'enrollment' && <p>{t('Add PriyoPet in your authenticator app with this setup key.','এই সেটআপ কী দিয়ে অথেন্টিকেটর অ্যাপে PriyoPet যোগ করুন।')} <code className="block break-all" dir="ltr">{factor.secret}</code></p>}
            <p id="staff-code-help" className="text-sm text-muted-foreground">
              {codeKind === 'totp' ? t('Open your authenticator and enter the current six-digit PriyoPet code.','অথেন্টিকেটর অ্যাপ খুলে PriyoPet-এর বর্তমান ছয় সংখ্যার কোড দিন।')
                : t('Enter one unused recovery code saved during setup.','সেটআপের সময় সংরক্ষিত একটি অব্যবহৃত রিকভারি কোড দিন।')}
            </p>
            <label className="block">{codeKind === 'totp' ? t('Authenticator code','অথেন্টিকেটর কোড') : t('Recovery code','রিকভারি কোড')}
              <Input value={code} onChange={e => { setCode(e.target.value); setError(null); }} required autoComplete="one-time-code"
                inputMode={codeKind === 'totp' ? 'numeric' : 'text'} spellCheck={false} autoCapitalize="none" maxLength={96}
                aria-describedby={error ? 'staff-code-help staff-code-error' : 'staff-code-help'} aria-invalid={Boolean(error)} />
            </label>
            {error && <p id="staff-code-error" role="alert" className="text-destructive">{error}</p>}
            <Button disabled={submitting} type="submit">{t('Verify','যাচাই করুন')}</Button>
            {factor.kind === 'challenge' && <Button type="button" variant="ghost" disabled={submitting} onClick={() => {
              setCodeKind(codeKind === 'totp' ? 'recovery' : 'totp'); setCode(''); setError(null);
            }}>{codeKind === 'totp' ? t('Use a recovery code','রিকভারি কোড ব্যবহার করুন') : t('Use an authenticator code','অথেন্টিকেটর কোড ব্যবহার করুন')}</Button>}
            <Button type="button" variant="ghost" disabled={submitting} onClick={() => {
              setFactor(null); setCodeKind('totp'); setCode(''); setError(null);
            }}>{t('Start over','আবার শুরু করুন')}</Button>
          </form>
        ) : <Form {...form}>
          <form onSubmit={onSubmit} className="space-y-5">
            <FormField
              control={form.control}
              name="email"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/70">{t('Email','ইমেইল')}</FormLabel>
                  <FormControl>
                    <Input
                      type="email"
                      placeholder="admin@priyopet.com"
                      className="h-11 rounded-xl border-[#1a3d1a]/15 focus-visible:ring-[#1a3d1a]/30"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="password"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[#1a3d1a]/70">{t('Password','পাসওয়ার্ড')}</FormLabel>
                  <FormControl>
                    <Input
                      type="password"
                      placeholder="••••••••"
                      className="h-11 rounded-xl border-[#1a3d1a]/15 focus-visible:ring-[#1a3d1a]/30"
                      {...field}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />

            {error && (
              <p className="text-sm text-destructive bg-red-50 rounded-xl px-3 py-2">{error}</p>
            )}

            <Button
              type="submit"
              disabled={submitting}
              className="w-full h-11 bg-[#1a3d1a] hover:bg-[#2a5a2a] text-white rounded-full shadow-sm transition-all duration-300 hover:scale-[1.02]"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 mr-2 animate-spin" /> {t('Signing in…','সাইন ইন হচ্ছে…')}
                </>
              ) : (
                <>
                  <LogIn className="w-4 h-4 mr-2" /> {t('Sign in','সাইন ইন করুন')}
                </>
              )}
            </Button>
          </form>
        </Form>}
      </div>
    </div>
  );
};

export default AdminLogin;
