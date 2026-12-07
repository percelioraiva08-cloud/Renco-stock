import React, { useState, useEffect } from 'react';
import {
  Lock,
  Mail,
  Eye,
  EyeOff,
  LogIn,
  LogOut,
  AlertCircle,
  ShieldCheck,
  ArrowLeft,
} from 'lucide-react';
import { RencoLogo } from '../RencoLogo';
import { RdaTrackingView } from './RdaTrackingView';
import {
  getTrackingSessionProfile,
  rdaTrackingService,
  subscribeTrackingSession,
} from '../../services/rdaTrackingService';
import { TrackingProfile } from '../../types/rdaTracking';
import { useLanguage } from '../../i18n/LanguageContext';

interface RdaTrackingPortalProps {
  /** Optional button to return to the standard warehouse login BEFORE signing in as Responsável */
  onBackToMainLogin?: () => void;
}

export const RdaTrackingPortal: React.FC<RdaTrackingPortalProps> = ({
  onBackToMainLogin,
}) => {
  const { t } = useLanguage();
  const [profile, setProfile] = useState<TrackingProfile | null>(() => {
    const p = getTrackingSessionProfile();
    return p?.role === 'RESPONSAVEL_RASTREIO' ? p : null;
  });

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [sessionNotice, setSessionNotice] = useState('');

  // Keep local state synchronized with in-memory session revocations/expiries
  useEffect(() => {
    return subscribeTrackingSession((nextProfile, reason) => {
      if (!nextProfile || nextProfile.role !== 'RESPONSAVEL_RASTREIO') {
        setProfile(null);
        if (reason) setSessionNotice(reason);
      } else {
        setProfile(nextProfile);
        setSessionNotice('');
      }
    });
  }, []);

  // Strict route confinement for Responsável de Rastreio: any URL manipulation redirects back to /rastreio-rda
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== '/rastreio-rda') {
      window.history.replaceState(null, '', '/rastreio-rda');
    }

    const enforceRoute = () => {
      if (window.location.pathname !== '/rastreio-rda') {
        window.history.replaceState(null, '', '/rastreio-rda');
      }
    };
    window.addEventListener('popstate', enforceRoute);
    window.addEventListener('hashchange', enforceRoute);
    return () => {
      window.removeEventListener('popstate', enforceRoute);
      window.removeEventListener('hashchange', enforceRoute);
    };
  }, [profile]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSessionNotice('');
    if (!identifier.trim() || !password.trim()) {
      setErrorMsg(t('rdaTracking.fillLoginFields'));
      return;
    }

    setIsSubmitting(true);
    try {
      const loggedProfile = await rdaTrackingService.loginResponsavel(identifier.trim(), password.trim());
      setProfile(loggedProfile);
      setPassword('');
    } catch (err: any) {
      setErrorMsg(err?.message || t('rdaTracking.errSignIn'));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleLogout = async () => {
    await rdaTrackingService.logout();
    setProfile(null);
    setPassword('');
  };

  // =========================================================================
  // AUTHENTICATED ISOLATED PORTAL (ZERO LINKS OR ACCESS TO REST OF APP)
  // =========================================================================
  if (profile) {
    return (
      <div className="min-h-[100dvh] w-full bg-slate-100 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
        {/* Minimal Isolated Header — No sidebar, no links to warehouse modules */}
        <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <RencoLogo size="md" circle={false} className="border-amber-500/40" />
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight text-slate-900 dark:text-white truncate">
                {t('rdaTracking.centralTitle')}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {t('rdaTracking.finalDestPembaSep')} {profile.name} ·{' '}
                {profile.canUpdate ? t('rdaTracking.updateAuthorized') : t('rdaTracking.readOnlyShort')}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-300 dark:hover:border-rose-800 text-xs font-bold text-slate-700 dark:text-slate-200 transition cursor-pointer whitespace-nowrap shrink-0 min-h-[40px]"
          >
            <LogOut className="w-4 h-4" />
            <span>Sair</span>
          </button>
        </header>

        <main className="flex-1 w-full max-w-[1440px] mx-auto p-3 sm:p-5 lg:p-6">
          <RdaTrackingView
            isolatedMode={true}
            onSessionInvalidated={(msg) => {
              setProfile(null);
              setSessionNotice(msg);
            }}
          />
        </main>
      </div>
    );
  }

  // =========================================================================
  // DEDICATED LOGIN SCREEN FOR RESPONSÁVEL DE RASTREIO
  // =========================================================================
  return (
    <div className="min-h-[100dvh] w-full bg-gradient-to-br from-slate-950 via-[#0d1527] to-slate-900 text-slate-100 flex flex-col justify-center items-center p-4 sm:p-6 relative overflow-x-hidden">
      <div className="w-full max-w-md relative z-10">
        {/* Brand Header */}
        <div className="text-center mb-5">
          <div className="relative inline-flex items-center justify-center mb-3">
            <div className="absolute -inset-2 rounded-[30px] bg-gradient-to-tr from-amber-500/30 via-orange-500/20 to-amber-300/25 blur-xl opacity-80 pointer-events-none" />
            <div className="relative inline-flex items-center justify-center p-1.5 rounded-[26px] bg-gradient-to-b from-amber-400/30 via-white/10 to-orange-500/15 border border-amber-400/35 shadow-2xl shadow-amber-500/20 backdrop-blur-md">
              <RencoLogo size="2xl" circle={false} className="border-amber-400/40 shadow-inner" />
            </div>
          </div>
          <h1 className="text-xl sm:text-2xl font-black tracking-wide text-white">
            {t('rdaTracking.headerTagPemba')}</h1>
          <p className="text-xs text-slate-400 mt-1">
            {t('rdaTracking.pembaPortalSubtitle')}</p>
        </div>

        {/* Login Card */}
        <div className="bg-slate-900/95 border border-slate-800 rounded-3xl p-5 sm:p-6 shadow-2xl backdrop-blur-xl space-y-4">
          <div className="border-b border-slate-800 pb-3 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-amber-500" />
            <h2 className="text-xs font-bold text-white uppercase tracking-wide">
              {t('rdaTracking.signInResponsible')}</h2>
          </div>

          {sessionNotice && (
            <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{sessionNotice}</span>
            </div>
          )}

          {errorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                {t('rdaTracking.emailOrPhone')}</label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t('rdaTracking.emailPhonePlaceholder')}
                  autoComplete="username"
                  required
                  className="w-full pl-10 pr-3.5 py-2.5 bg-slate-950/90 border border-slate-700/80 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-hidden focus:ring-2 focus:ring-amber-500 min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold text-slate-300 uppercase tracking-wider mb-1.5">
                {t('login.passwordPlaceholder')}</label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t('rdaTracking.enterPasswordOrPin')}
                  autoComplete="current-password"
                  required
                  className="w-full pl-10 pr-11 py-2.5 bg-slate-950/90 border border-slate-700/80 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-hidden focus:ring-2 focus:ring-amber-500 min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer p-1"
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 px-4 bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-slate-950 font-black rounded-xl shadow-lg shadow-amber-500/20 flex items-center justify-center gap-2 transition cursor-pointer disabled:opacity-50 text-xs uppercase tracking-wider min-h-[46px]"
            >
              {isSubmitting ? (
                <div className="w-4 h-4 border-2 border-slate-950 border-t-transparent rounded-full animate-spin" />
              ) : (
                <>
                  <LogIn className="w-4 h-4" />
                  <span>{t('rdaTracking.enterRdaTracking')}</span>
                </>
              )}
            </button>
          </form>

          {onBackToMainLogin && (
            <div className="pt-3 border-t border-slate-800 text-center">
              <button
                type="button"
                onClick={onBackToMainLogin}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-amber-400 transition cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>{t('rdaTracking.backToGeneralWarehouse')}</span>
              </button>
            </div>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-500">
          {t('rdaTracking.portalSecurityFooter')}</p>
      </div>
    </div>
  );
};
