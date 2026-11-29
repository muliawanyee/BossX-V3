import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
} from 'firebase/auth';
import {
  AlertCircle,
  ArrowRight,
  AtSign,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Moon,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import {type FormEvent, useState} from 'react';
import {auth, googleProvider} from '../firebase';
import {
  USERNAME_PATTERN,
  type AuthProviderKind,
  usernameToSyntheticEmail,
} from '../types/auth';
import {BossXLogo} from './BossXLogo';

interface AuthViewProps {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onAuthIntent?: (intent: {
    authProvider: AuthProviderKind;
    username?: string;
    displayName?: string;
  }) => void;
}

type AuthMode = 'login' | 'register';
type CredentialMethod = 'username' | 'email';

function mapFirebaseAuthError(error: unknown): {
  message: string;
  needsEmailProviderEnable: boolean;
} {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as {code?: string}).code)
      : '';

  switch (code) {
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return {
        message:
          'Metode login Username/Email & Password belum diaktifkan di Firebase Console proyek Anda. Aktifkan provider "Email/Password" di Authentication > Sign-in method, atau gunakan tombol Masuk dengan Google.',
        needsEmailProviderEnable: true,
      };
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return {
        message: 'Username/Email atau password salah. Silakan periksa kembali.',
        needsEmailProviderEnable: false,
      };
    case 'auth/email-already-in-use':
      return {
        message:
          'Username atau email ini sudah terdaftar. Silakan pindah ke tab Masuk.',
        needsEmailProviderEnable: false,
      };
    case 'auth/invalid-email':
      return {
        message: 'Format alamat email tidak valid.',
        needsEmailProviderEnable: false,
      };
    case 'auth/weak-password':
      return {
        message: 'Password minimal harus terdiri dari 6 karakter.',
        needsEmailProviderEnable: false,
      };
    case 'auth/too-many-requests':
      return {
        message:
          'Terlalu banyak percobaan gagal. Silakan tunggu beberapa saat lalu coba lagi.',
        needsEmailProviderEnable: false,
      };
    case 'auth/popup-closed-by-user':
      return {
        message: 'Jendela login Google ditutup sebelum selesai.',
        needsEmailProviderEnable: false,
      };
    case 'auth/popup-blocked':
      return {
        message:
          'Popup Google diblokir oleh browser. Izinkan popup lalu coba klik lagi.',
        needsEmailProviderEnable: false,
      };
    default: {
      const msg =
        error instanceof Error ? error.message : 'Gagal melakukan autentikasi.';
      return {
        message: msg,
        needsEmailProviderEnable: false,
      };
    }
  }
}

export function AuthView({
  theme,
  onToggleTheme,
  onAuthIntent,
}: AuthViewProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [method, setMethod] = useState<CredentialMethod>('username');
  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [errorBanner, setErrorBanner] = useState<{
    message: string;
    needsEmailProviderEnable: boolean;
  } | null>(null);

  const isLight = theme === 'light';

  const handleModeChange = (nextMode: AuthMode) => {
    setMode(nextMode);
    setErrorBanner(null);
  };

  const handleMethodChange = (nextMethod: CredentialMethod) => {
    setMethod(nextMethod);
    setErrorBanner(null);
  };

  const handleCredentialSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setErrorBanner(null);

    const trimmedPassword = password;
    if (trimmedPassword.length < 6) {
      setErrorBanner({
        message: 'Password minimal 6 karakter.',
        needsEmailProviderEnable: false,
      });
      return;
    }

    let targetEmail = '';
    let cleanUsername = '';
    let cleanDisplayName = displayName.trim().slice(0, 80);

    if (method === 'username') {
      cleanUsername = username.trim().toLowerCase();
      if (!USERNAME_PATTERN.test(cleanUsername)) {
        setErrorBanner({
          message:
            'Username harus 3–24 karakter (huruf, angka, atau underscore _).',
          needsEmailProviderEnable: false,
        });
        return;
      }
      targetEmail = usernameToSyntheticEmail(cleanUsername);
      if (!cleanDisplayName) {
        cleanDisplayName = username.trim().slice(0, 80);
      }
    } else {
      const cleanEmail = email.trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@') || cleanEmail.length > 160) {
        setErrorBanner({
          message: 'Masukkan alamat email yang valid (maksimal 160 karakter).',
          needsEmailProviderEnable: false,
        });
        return;
      }
      targetEmail = cleanEmail;
      if (!cleanDisplayName) {
        cleanDisplayName = cleanEmail.split('@')[0]?.slice(0, 80) || 'Validator';
      }
    }

    setSubmitting(true);
    try {
      onAuthIntent?.({
        authProvider: method,
        username: cleanUsername,
        displayName: cleanDisplayName,
      });

      if (mode === 'register') {
        const cred = await createUserWithEmailAndPassword(
          auth,
          targetEmail,
          trimmedPassword
        );
        if (cleanDisplayName) {
          await updateProfile(cred.user, {
            displayName: cleanDisplayName,
          });
        }
      } else {
        await signInWithEmailAndPassword(auth, targetEmail, trimmedPassword);
      }
    } catch (error) {
      setErrorBanner(mapFirebaseAuthError(error));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setErrorBanner(null);
    setGoogleSubmitting(true);
    try {
      onAuthIntent?.({
        authProvider: 'google',
      });
      await signInWithPopup(auth, googleProvider);
    } catch (error) {
      setErrorBanner(mapFirebaseAuthError(error));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const isBusy = submitting || googleSubmitting;

  return (
    <div className="relative flex min-h-screen w-full flex-col justify-between bg-[#F6F7F9] text-slate-900 dark:bg-[#080A0F] dark:text-[#F3F4F6]">
      {/* Top Bar */}
      <header className="flex h-16 items-center justify-between border-b border-slate-200/80 bg-white/85 px-4 backdrop-blur-md dark:border-white/[0.07] dark:bg-[#0D1017]/85 sm:px-6 lg:px-8">
        <BossXLogo />

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={isLight ? 'Aktifkan Mode Gelap' : 'Aktifkan Mode Terang'}
          className="inline-flex h-10 items-center gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.03] dark:text-slate-200 dark:hover:bg-white/[0.06] transition-colors"
        >
          {isLight ? (
            <>
              <Moon className="h-4 w-4" />
              <span className="hidden sm:inline">Mode Gelap</span>
            </>
          ) : (
            <>
              <Sun className="h-4 w-4 text-[#E8C76A]" />
              <span className="hidden sm:inline">Mode Terang</span>
            </>
          )}
        </button>
      </header>

      {/* Main Centered Auth Card */}
      <main className="flex flex-1 items-center justify-center p-4 sm:p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200/90 bg-white p-6 shadow-[0_20px_50px_rgba(15,23,42,0.08)] dark:border-[#1E293B] dark:bg-[#0B1221] dark:shadow-[0_24px_60px_rgba(0,0,0,0.65)] sm:p-7">
          {/* Card Header */}
          <div className="flex items-start justify-between gap-3">
            <div>
              <h1 className="font-display text-xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
                {mode === 'login' ? 'Masuk ke Validator' : 'Daftar Akun Validator'}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Akses dashboard BossX Masternode menggunakan Username, Email, atau akun Google.
              </p>
            </div>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#C9A24D]/40 bg-[#C9A24D]/10 text-[#9A7426] dark:border-[#E2BC5E]/35 dark:bg-[#E2BC5E]/10 dark:text-[#E8C76A]">
              <ShieldCheck className="h-5 w-5" />
            </span>
          </div>

          {/* Login / Register Mode Switch */}
          <div
            role="tablist"
            aria-label="Mode autentikasi"
            className="mt-5 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200/80 bg-slate-100/80 p-1 dark:border-[#1F2D45] dark:bg-[#0E1729]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => handleModeChange('login')}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'login'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-[#17233B] dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Masuk
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'register'}
              onClick={() => handleModeChange('register')}
              className={`h-9 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'register'
                  ? 'bg-white text-slate-900 shadow-xs dark:bg-[#17233B] dark:text-white'
                  : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200'
              }`}
            >
              Daftar Akun
            </button>
          </div>

          {/* Method Choice: Username vs Email */}
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pilih Metode Kredensial
            </p>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => handleMethodChange('username')}
                aria-pressed={method === 'username'}
                className={`flex h-10 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors ${
                  method === 'username'
                    ? 'border-[#C9A24D] bg-[#C9A24D]/12 text-[#8A691E] dark:border-[#E2BC5E] dark:bg-[#E2BC5E]/15 dark:text-[#F3D78B]'
                    : 'border-slate-200/85 bg-white text-slate-600 hover:border-slate-300 dark:border-[#1E293B] dark:bg-[#0E1729] dark:text-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <AtSign className="h-3.5 w-3.5" />
                <span>Username</span>
              </button>

              <button
                type="button"
                onClick={() => handleMethodChange('email')}
                aria-pressed={method === 'email'}
                className={`flex h-10 items-center justify-center gap-2 rounded-xl border text-xs font-semibold transition-colors ${
                  method === 'email'
                    ? 'border-cyan-600 bg-cyan-500/12 text-cyan-800 dark:border-[#00E5FF] dark:bg-[#00E5FF]/15 dark:text-[#22D3EE]'
                    : 'border-slate-200/85 bg-white text-slate-600 hover:border-slate-300 dark:border-[#1E293B] dark:bg-[#0E1729] dark:text-slate-300 dark:hover:border-slate-600'
                }`}
              >
                <Mail className="h-3.5 w-3.5" />
                <span>Email</span>
              </button>
            </div>
          </div>

          {/* Error Banner */}
          {errorBanner && (
            <div
              role="alert"
              className="mt-4 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs leading-relaxed text-rose-700 dark:border-rose-400/35 dark:text-rose-300"
            >
              <div className="flex items-start gap-2">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p>{errorBanner.message}</p>
                </div>
              </div>
            </div>
          )}

          {/* Credential Form */}
          <form onSubmit={handleCredentialSubmit} className="mt-4 space-y-3.5">
            {mode === 'register' && (
              <div>
                <label
                  htmlFor="auth-display-name"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Nama Lengkap Validator
                </label>
                <div className="relative">
                  <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-display-name"
                    type="text"
                    maxLength={80}
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Contoh: Fery Muliawan"
                    className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#C9A24D] focus:bg-white focus:outline-none dark:border-[#1F2D45] dark:bg-[#0E1729] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#E2BC5E]"
                  />
                </div>
              </div>
            )}

            {method === 'username' ? (
              <div>
                <label
                  htmlFor="auth-username"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Username
                </label>
                <div className="relative">
                  <AtSign className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-username"
                    type="text"
                    autoComplete="username"
                    maxLength={24}
                    required
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="contoh: fery_muliawan"
                    className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#C9A24D] focus:bg-white focus:outline-none dark:border-[#1F2D45] dark:bg-[#0E1729] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#E2BC5E]"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  3–24 karakter: huruf, angka, atau underscore (_).
                </p>
              </div>
            ) : (
              <div>
                <label
                  htmlFor="auth-email"
                  className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Alamat Email
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    id="auth-email"
                    type="email"
                    autoComplete="email"
                    maxLength={160}
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nama@email.com"
                    className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 pr-3.5 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-cyan-600 focus:bg-white focus:outline-none dark:border-[#1F2D45] dark:bg-[#0E1729] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#00E5FF]"
                  />
                </div>
              </div>
            )}

            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={
                    mode === 'register' ? 'new-password' : 'current-password'
                  }
                  minLength={6}
                  maxLength={128}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="h-11 w-full rounded-xl border border-slate-200/90 bg-slate-50/70 pr-10 pl-10 text-sm text-slate-900 placeholder:text-slate-400 focus:border-[#C9A24D] focus:bg-white focus:outline-none dark:border-[#1F2D45] dark:bg-[#0E1729] dark:text-slate-100 dark:placeholder:text-slate-500 dark:focus:border-[#E2BC5E]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={
                    showPassword ? 'Sembunyikan password' : 'Lihat password'
                  }
                  className="absolute top-1/2 right-2.5 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                >
                  {showPassword ? (
                    <EyeOff className="h-4 w-4" />
                  ) : (
                    <Eye className="h-4 w-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isBusy}
              className="mt-1 inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#C9A24D] to-[#A9822D] px-4 text-xs font-bold text-slate-950 shadow-sm hover:brightness-105 disabled:opacity-60 dark:from-[#E2BC5E] dark:to-[#C9A24D] transition-all"
            >
              <span>
                {submitting
                  ? 'Memproses...'
                  : mode === 'login'
                    ? `Masuk dengan ${method === 'username' ? 'Username' : 'Email'}`
                    : `Daftar dengan ${method === 'username' ? 'Username' : 'Email'}`}
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Divider */}
          <div className="my-5 flex items-center gap-3">
            <div className="h-px flex-1 bg-slate-200/80 dark:bg-white/[0.08]" />
            <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
              atau lanjutkan dengan
            </span>
            <div className="h-px flex-1 bg-slate-200/80 dark:bg-white/[0.08]" />
          </div>

          {/* Google Sign-In Button */}
          <button
            type="button"
            onClick={handleGoogleSignIn}
            disabled={isBusy}
            className="flex h-11 w-full items-center justify-center gap-2.5 rounded-xl border border-slate-200/90 bg-white px-4 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 dark:border-[#25334D] dark:bg-[#0E1729] dark:text-slate-100 dark:hover:border-[#00E5FF]/50 dark:hover:bg-[#132038] transition-colors"
          >
            <svg
              className="h-4 w-4 shrink-0"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
            <span>
              {googleSubmitting
                ? 'Menghubungkan Google...'
                : mode === 'login'
                  ? 'Masuk dengan Google'
                  : 'Daftar dengan Google'}
            </span>
          </button>
        </div>
      </main>

      <footer className="py-4 text-center text-[11px] text-slate-500 dark:text-slate-500">
        BossX Masternode Validator · Autentikasi Terenkripsi Firebase
      </footer>
    </div>
  );
}
