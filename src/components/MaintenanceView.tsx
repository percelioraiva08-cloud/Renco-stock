import React, { useState } from 'react';
import { ShieldAlert, AlertTriangle, Lock, UserCheck, KeyRound, ArrowRight, PhoneCall, Mail, Sparkles, RefreshCw, LogIn } from 'lucide-react';
import { RencoLogo } from './RencoLogo';
import { authService } from '../services/authService';
import { AppUser } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface MaintenanceViewProps {
  maintenanceMessage?: string;
  onAdminLoginSuccess: (user: AppUser) => void;
  onCheckStatus?: () => void;
  isCheckingStatus?: boolean;
}

export const MaintenanceView: React.FC<MaintenanceViewProps> = ({
  maintenanceMessage,
  onAdminLoginSuccess,
  onCheckStatus,
  isCheckingStatus = false,
}) => {
  const { t } = useLanguage();
  const [showAdminModal, setShowAdminModal] = useState(false);
  const [adminUsername, setAdminUsername] = useState('praiva');
  const [adminPassword, setAdminPassword] = useState('');
  const [adminError, setAdminError] = useState<string | null>(null);
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const defaultMessage =
    'Lamentamos, a aplicação está temporariamente fora de serviço para manutenção. Em caso de dúvida, contacte o administrador.';

  const handleAdminSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adminPassword.trim()) {
      setAdminError('Introduza a palavra-passe do administrador.');
      return;
    }

    setIsLoggingIn(true);
    setAdminError(null);

    try {
      const loginRes = authService.login(adminUsername.trim(), adminPassword.trim());

      if (!loginRes.success || !loginRes.user) {
        setAdminError(loginRes.error || 'Palavra-passe ou utilizador incorreto.');
        setIsLoggingIn(false);
        return;
      }

      if (loginRes.user.funcao !== 'ADMIN') {
        setAdminError('Acesso recusado: Apenas contas de Administrador podem aceder durante a manutenção.');
        setIsLoggingIn(false);
        return;
      }

      onAdminLoginSuccess(loginRes.user);
      setShowAdminModal(false);
    } catch (err: any) {
      setAdminError('Erro ao autenticar administrador: ' + (err.message || 'Falha de ligação'));
    } finally {
      setIsLoggingIn(false);
    }
  };

  return (
    <div className="min-h-screen w-full bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6 relative overflow-hidden select-none">
      {/* Background Decorative Glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 sm:w-[600px] h-96 sm:h-[600px] bg-amber-500/10 dark:bg-amber-600/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute bottom-10 right-10 w-80 h-80 bg-blue-600/10 rounded-full blur-3xl pointer-events-none" />

      {/* Main Glassmorphism Maintenance Card */}
      <div className="w-full max-w-2xl bg-slate-900/90 backdrop-blur-xl border border-amber-500/30 dark:border-amber-500/20 rounded-3xl p-6 sm:p-10 shadow-2xl shadow-amber-950/20 relative z-10 flex flex-col items-center text-center space-y-6">
        
        {/* Header Branding */}
        <div className="flex items-center justify-center gap-3 border-b border-slate-800/80 pb-5 w-full">
          <RencoLogo className="h-10 w-auto" />
          <div className="text-left">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-widest block">{t('shell.rencoMzUpper')}</span>
            <span className="text-xs font-extrabold text-amber-400">{t('shell.warehouseMgmtSystem')}</span>
          </div>
        </div>

        {/* Large Glowing Warning Icon */}
        <div className="relative my-2">
          <div className="absolute -inset-4 rounded-full bg-amber-500/20 animate-ping opacity-75 pointer-events-none" />
          <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-3xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center shadow-xl shadow-amber-500/30 border-2 border-amber-300/40">
            <AlertTriangle className="w-14 h-14 sm:w-16 sm:h-16 stroke-[2.2]" />
          </div>
        </div>

        {/* Big Warning Exclamation Headline */}
        <div className="space-y-2 max-w-xl">
          <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-amber-400 text-xs font-black uppercase tracking-wider">
            <ShieldAlert className="w-4 h-4" />
            <span>{t('shell.systemTemporarilyOffline')}</span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-black text-white tracking-tight leading-snug">
            {t('shell.appInMaintenance')}</h1>

          <p className="text-sm sm:text-base text-slate-300 font-medium leading-relaxed bg-slate-950/60 p-4 rounded-2xl border border-slate-800 text-amber-200/90 shadow-inner">
            {maintenanceMessage && maintenanceMessage.trim() !== '' ? maintenanceMessage : defaultMessage}
          </p>
        </div>

        {/* Contact Info Card */}
        <div className="w-full bg-slate-950/80 rounded-2xl p-4 border border-slate-800 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-400">
          <div className="flex items-center gap-3 text-left">
            <div className="p-2.5 rounded-xl bg-slate-800 text-amber-400 shrink-0">
              <Mail className="w-4 h-4" />
            </div>
            <div>
              <p className="font-bold text-slate-200">{t('shell.inCaseEmergency')}</p>
              <p className="text-slate-400">{t('shell.contactAdmin')} <strong className="text-slate-200">Percélio Raiva</strong></p>
              <p className="text-amber-400 font-mono text-[11px]">percelio.raiva@renco.it</p>
            </div>
          </div>

          {onCheckStatus && (
            <button
              type="button"
              onClick={onCheckStatus}
              disabled={isCheckingStatus}
              className="px-3.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl font-bold transition flex items-center gap-2 shrink-0 border border-slate-700 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCheckingStatus ? 'animate-spin text-amber-400' : ''}`} />
              <span>{isCheckingStatus ? t('rdaTracking.verifying') : t('shell.checkStatus')}</span>
            </button>
          )}
        </div>

        {/* Access Restriction Notice & Admin Login Trigger */}
        <div className="w-full pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-slate-800/80">
          <div className="text-left text-xs text-slate-500 flex items-center gap-2">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>{t('shell.blockedNormalUsers')}</span>
          </div>

          <button
            type="button"
            onClick={() => setShowAdminModal(true)}
            className="w-full sm:w-auto px-5 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-slate-950 font-black rounded-xl text-xs transition shadow-lg shadow-amber-500/20 cursor-pointer flex items-center justify-center gap-2 border border-amber-300/30"
          >
            <UserCheck className="w-4 h-4" />
            <span>{t('shell.restrictedForAdmin')}</span>
          </button>
        </div>
      </div>

      {/* Admin Login Modal */}
      {showAdminModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-4 relative">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400">
                  <Lock className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white uppercase tracking-wider">{t('shell.adminLogin')}</h3>
                  <p className="text-[11px] text-slate-400">{t('shell.adminAuthDisableMaint')}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAdminModal(false)}
                className="text-slate-400 hover:text-white p-1 rounded-lg hover:bg-slate-800 transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleAdminSubmit} className="space-y-4">
              {adminError && (
                <div className="p-3 bg-red-950/60 border border-red-800/80 rounded-xl text-xs text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                  <span>{adminError}</span>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">
                  {t('shell.adminUser')}</label>
                <div className="relative">
                  <input
                    type="text"
                    value={adminUsername}
                    onChange={(e) => setAdminUsername(e.target.value)}
                    placeholder="praiva ou admin"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-medium outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">
                  {t('login.password')}</label>
                <div className="relative">
                  <input
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="••••••••"
                    autoFocus
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs text-white font-medium outline-none focus:border-amber-500 focus:ring-1 focus:ring-amber-500"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAdminModal(false)}
                  className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl text-xs font-bold transition cursor-pointer"
                >
                  {t('common.cancel')}</button>
                <button
                  type="submit"
                  disabled={isLoggingIn}
                  className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-slate-950 rounded-xl text-xs font-black transition shadow-md flex items-center gap-1.5 cursor-pointer"
                >
                  {isLoggingIn ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <LogIn className="w-3.5 h-3.5" />
                  )}
                  <span>{t('shell.signInAsAdmin')}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Footer Branding */}
      <footer className="mt-8 text-[11px] text-slate-500 font-medium">
        {t('shell.rencoMzFooter')} {new Date().getFullYear()}
      </footer>
    </div>
  );
};
