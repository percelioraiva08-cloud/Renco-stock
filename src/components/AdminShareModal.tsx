import React, { useState, useEffect, useId } from 'react';
import {
  X,
  Share2,
  Copy,
  Check,
  QrCode,
  Smartphone,
  ExternalLink,
  Shield,
  Download,
  Send,
  Mail,
  Lock,
  Sparkles,
  Command,
  Info,
} from 'lucide-react';
import QRCode from 'qrcode';
import { UserRole } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface AdminShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  userRole: UserRole;
  userName?: string;
}

export const AdminShareModal: React.FC<AdminShareModalProps> = ({
  isOpen,
  onClose,
  userRole,
  userName = 'Administrador',
}) => {
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);
  const [qrCodeDataUrl, setQrCodeDataUrl] = useState<string>('');
  const [isGeneratingQr, setIsGeneratingQr] = useState(false);

  // Link Oficial de Partilha (compatível com o link atual do Cloud Run e com o domínio personalizado appstock.renco.co.mz)
  const CLOUD_RUN_SHARED_URL = 'https://ais-pre-hcf2jtsk72354srjig6xmo-672632512376.europe-west2.run.app';
  const CUSTOM_DOMAIN_URL = 'https://appstock.renco.co.mz';
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isCustomDomainActive =
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase() === 'appstock.renco.co.mz';
  const OFFICIAL_SHARED_URL = isCustomDomainActive ? CUSTOM_DOMAIN_URL : CLOUD_RUN_SHARED_URL;
  const [selectedUrlType, setSelectedUrlType] = useState<'official' | 'current'>('official');

  const shareUrl = selectedUrlType === 'official' ? OFFICIAL_SHARED_URL : (currentOrigin || OFFICIAL_SHARED_URL);

  const isAdmin = userRole === 'ADMIN';

  // Gerar QR Code em alta definição
  useEffect(() => {
    if (!isOpen || !isAdmin) return;

    let isMounted = true;
    setIsGeneratingQr(true);

    QRCode.toDataURL(shareUrl, {
      width: 320,
      margin: 2,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
      errorCorrectionLevel: 'H',
    })
      .then((url) => {
        if (isMounted) {
          setQrCodeDataUrl(url);
          setIsGeneratingQr(false);
        }
      })
      .catch((err) => {
        console.error('Erro ao gerar código QR:', err);
        if (isMounted) setIsGeneratingQr(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, shareUrl, isAdmin]);

  if (!isOpen) return null;

  // Proteção rigorosa de segurança: apenas ADMINISTRADOR pode aceder
  if (!isAdmin) {
    return (
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
        <div className="bg-slate-900 border border-rose-500/50 rounded-2xl max-w-md w-full p-6 text-white space-y-4 shadow-2xl">
          <div className="w-12 h-12 rounded-xl bg-rose-500/20 text-rose-400 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <div className="text-center space-y-1">
            <h3 className="text-base font-bold text-rose-300">{t('shell.restrictedToAdmin')}</h3>
            <p className="text-xs text-slate-400">
              {t('modals.onlyAdminShareMsg')}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl transition cursor-pointer"
          >
            {t('common.close')}</button>
        </div>
      </div>
    );
  }

  // Copiar link oficial
  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      // Fallback manual
      const input = document.createElement('input');
      input.value = shareUrl;
      document.body.appendChild(input);
      input.select();
      document.execCommand('copy');
      document.body.removeChild(input);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  // Partilhar nativo no dispositivo (Web Share API)
  const handleNativeShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: t('modals.rencoStockMgmtTitle'),
          text: t('modals.officialAccessRencoMz'),
          url: shareUrl,
        });
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          handleCopyLink();
        }
      }
    } else {
      handleCopyLink();
    }
  };

  // Enviar convite via WhatsApp
  const handleWhatsAppShare = () => {
    const text = encodeURIComponent(
      `*RENCO MOÇAMBIQUE — Sistema de Gestão de Stock*\n\n` +
      `Olá! O Administrador (${userName}) partilhou consigo o acesso oficial ao Sistema de Armazéns da RENCO Moçambique:\n\n` +
      `🔗 *Aceder à Aplicação:*\n${shareUrl}\n\n` +
      `📱 *Dica para Telemóvel:* Abra no Chrome ou Safari e selecione "Adicionar ao Ecrã Principal" para instalar como aplicação.`
    );
    window.open(`https://api.whatsapp.com/send?text=${text}`, '_blank');
  };

  // Enviar convite por E-mail
  const handleEmailShare = () => {
    const subject = encodeURIComponent('Acesso Oficial — Sistema de Gestão de Stock RENCO Moçambique');
    const body = encodeURIComponent(
      `Caro Colaborador,\n\n` +
      `Foi-lhe concedido acesso ao Sistema de Gestão de Stock e Requisições (RDA) da RENCO Moçambique.\n\n` +
      `Link Oficial de Acesso:\n${shareUrl}\n\n` +
      `A aplicação funciona perfeitamente em computadores, tablets e telemóveis Android/iOS.\n\n` +
      `Com os melhores cumprimentos,\n` +
      `${userName}\nWarehouse Manager | RENCO Moçambique`
    );
    window.location.href = `mailto:?subject=${subject}&body=${body}`;
  };

  // Descarregar QR Code como imagem PNG
  const handleDownloadQrCode = () => {
    if (!qrCodeDataUrl) return;
    const a = document.createElement('a');
    a.href = qrCodeDataUrl;
    a.download = 'armazem-pemba-qrcode-acesso.png';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/80 backdrop-blur-xs animate-in fade-in">
      <div className="bg-slate-900 border border-slate-700/80 rounded-2xl max-w-lg w-full overflow-hidden shadow-2xl text-white flex flex-col max-h-[92vh]">
        {/* Header do Modal */}
        <div className="p-4 sm:p-5 bg-linear-to-r from-blue-900/80 via-indigo-900/80 to-slate-900 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-blue-600/30 text-blue-400 border border-blue-500/40 flex items-center justify-center shrink-0">
              <Share2 className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm sm:text-base font-black uppercase tracking-wider text-white">
                  {t('modals.appSharingTitle')}</h3>
                <span className="px-2 py-0.5 rounded-full text-[9px] font-black uppercase bg-emerald-500 text-black flex items-center gap-1 shadow-xs">
                  <Shield className="w-2.5 h-2.5" />
                  {t('modals.adminExclusive')}</span>
              </div>
              <p className="text-[11px] text-blue-200/80">
                {t('modals.officialAccessPemba')}</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 transition cursor-pointer"
            title={t('modals.closeEsc')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Indicador de Atalho de Teclado */}
        <div className="px-4 sm:px-5 py-2 bg-slate-950/90 border-b border-slate-800/80 flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <Command className="w-3.5 h-3.5 text-blue-400" />
            <span className="text-[11px] font-medium">{t('modals.keyboardShortcutHint')}</span>
          </div>
          <div className="flex items-center gap-1 font-mono font-bold text-[10.5px]">
            <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-blue-300 shadow-2xs">Ctrl</kbd>
            <span className="text-slate-500">+</span>
            <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-blue-300 shadow-2xs">Shift</kbd>
            <span className="text-slate-500">+</span>
            <kbd className="px-1.5 py-0.5 bg-slate-800 border border-slate-700 rounded text-blue-300 shadow-2xs">S</kbd>
          </div>
        </div>

        {/* Conteúdo com Scroll */}
        <div className="p-4 sm:p-5 overflow-y-auto space-y-4 text-xs">
          {/* Seleção do Tipo de Endereço */}
          <div className="space-y-1.5">
            <label className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('modals.chooseLinkToShare')}</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setSelectedUrlType('official')}
                className={`p-2 rounded-xl text-left border transition cursor-pointer ${
                  selectedUrlType === 'official'
                    ? 'bg-blue-600/20 border-blue-500 text-white font-bold'
                    : 'bg-slate-800/60 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs text-blue-300 font-bold">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{t('modals.officialPublicLink')}</span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5 font-mono">
                  {isCustomDomainActive ? 'appstock.renco.co.mz' : 'ais-pre-hcf2jtsk...run.app'}
                </div>
              </button>

              <button
                type="button"
                onClick={() => setSelectedUrlType('current')}
                className={`p-2 rounded-xl text-left border transition cursor-pointer ${
                  selectedUrlType === 'current'
                    ? 'bg-blue-600/20 border-blue-500 text-white font-bold'
                    : 'bg-slate-800/60 border-slate-700 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs text-blue-300 font-bold">
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>{t('modals.currentNetAddress')}</span>
                </div>
                <div className="text-[10px] text-slate-400 truncate mt-0.5 font-mono">
                  {currentOrigin || 'localhost:3000'}
                </div>
              </button>
            </div>
          </div>

          {/* Campo de Link com Botão Copiar */}
          <div className="space-y-1.5">
            <label className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('modals.officialSystemUrl')}</label>
            <div className="flex items-center gap-1.5">
              <div className="flex-1 bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-xs font-mono text-emerald-300 truncate select-all">
                {shareUrl}
              </div>
              <button
                type="button"
                onClick={handleCopyLink}
                className={`px-3 py-2 rounded-xl font-bold text-xs flex items-center gap-1.5 shadow-md transition cursor-pointer ${
                  copied
                    ? 'bg-emerald-600 text-white'
                    : 'bg-blue-600 hover:bg-blue-500 text-white'
                }`}
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? t('modals.copiedExcl') : t('modals.copy')}</span>
              </button>
            </div>
          </div>

          {/* Código QR Interativo */}
          <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row items-center gap-4 text-center sm:text-left">
            <div className="w-36 h-36 bg-white p-2 rounded-xl shrink-0 shadow-lg flex items-center justify-center">
              {isGeneratingQr ? (
                <div className="text-slate-400 text-xs font-bold">{t('modals.generatingQr')}</div>
              ) : qrCodeDataUrl ? (
                <img
                  src={qrCodeDataUrl}
                  alt={t('modals.qrCodePemba')}
                  className="w-full h-full object-contain"
                />
              ) : (
                <QrCode className="w-12 h-12 text-slate-400" />
              )}
            </div>

            <div className="space-y-2 flex-1">
              <div>
                <h4 className="text-xs font-black uppercase text-white flex items-center justify-center sm:justify-start gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-blue-400" />
                  <span>{t('modals.qrForPhonesTablets')}</span>
                </h4>
                <p className="text-[11px] text-slate-400 leading-relaxed mt-1">
                  {t('modals.qrScanHint')}</p>
              </div>

              <div className="flex items-center justify-center sm:justify-start gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={handleDownloadQrCode}
                  disabled={!qrCodeDataUrl}
                  className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-lg text-[11px] font-bold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                  title={t('modals.downloadQrWarehousePrint')}
                >
                  <Download className="w-3 h-3 text-blue-400" />
                  <span>{t('modals.downloadQrPng')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Botões de Ações Rápidas de Partilha */}
          <div className="space-y-1.5 pt-1">
            <label className="text-[10.5px] font-bold text-slate-400 uppercase tracking-wider block">
              {t('modals.quickSendChannels')}</label>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <button
                type="button"
                onClick={handleWhatsAppShare}
                className="p-2.5 bg-emerald-950/70 hover:bg-emerald-900/90 text-emerald-200 border border-emerald-700/80 rounded-xl font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Send className="w-4 h-4 text-emerald-400" />
                <span>WhatsApp</span>
              </button>

              <button
                type="button"
                onClick={handleEmailShare}
                className="p-2.5 bg-indigo-950/70 hover:bg-indigo-900/90 text-indigo-200 border border-indigo-700/80 rounded-xl font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Mail className="w-4 h-4 text-indigo-400" />
                <span>{t('modals.corpEmail')}</span>
              </button>

              <button
                type="button"
                onClick={handleNativeShare}
                className="p-2.5 bg-blue-950/70 hover:bg-blue-900/90 text-blue-200 border border-blue-700/80 rounded-xl font-bold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <Smartphone className="w-4 h-4 text-blue-400" />
                <span>{t('modals.device')}</span>
              </button>
            </div>
          </div>

          {/* Guia de Instalação PWA para Operadores */}
          <div className="bg-slate-950/50 border border-slate-800 rounded-xl p-3 text-[11px] space-y-1.5 text-slate-300">
            <div className="flex items-center gap-1.5 font-bold text-blue-300 uppercase text-[10.5px]">
              <Info className="w-3.5 h-3.5 shrink-0" />
              <span>{t('modals.howToInstallMobile')}</span>
            </div>
            <ul className="space-y-1 pl-4 list-disc text-slate-400 text-[10.5px]">
              <li>
                <strong className="text-slate-200">Android (Chrome):</strong> {t('modals.androidInstallSteps')} <span className="text-white font-semibold">{t('b5.addToHomeScreen')}</span> ou <span className="text-white font-semibold">{t('b5.installAppQuote')}</span>.
              </li>
              <li>
                <strong className="text-slate-200">iPhone / iPad (Safari):</strong> {t('modals.iosInstallSteps')} <span className="text-white font-semibold">{t('b5.homeScreenQuote')}</span>.
              </li>
            </ul>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 sm:p-4 bg-slate-950 border-t border-slate-800 flex items-center justify-between gap-2">
          <span className="text-[11px] text-slate-400 font-medium hidden sm:inline">
            {t('modals.reservedAccessPemba')}</span>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto px-5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold rounded-xl transition cursor-pointer"
          >
            {t('modals.finishAndClose')}</button>
        </div>
      </div>
    </div>
  );
};
