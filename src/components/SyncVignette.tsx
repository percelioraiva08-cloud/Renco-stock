import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import syncVignetteHtml from '../assets/rencoSyncVinheta.html?raw';
import { useLanguage } from '../i18n/LanguageContext';

interface SyncVignetteProps {
  visible: boolean;
  statusText?: string;
  progress?: number | null;
}

const FADE_OUT_MS = 350;

export const SyncVignette: React.FC<SyncVignetteProps> = ({
  visible,
  statusText = 'A sincronizar',
  progress = null,
}) => {
  const { t } = useLanguage();
  const [mounted, setMounted] = useState(visible);
  const [fadingOut, setFadingOut] = useState(false);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      setFadingOut(false);
      return;
    }

    if (!mounted) return;
    setFadingOut(true);
    const timer = window.setTimeout(() => {
      setMounted(false);
      setFadingOut(false);
    }, FADE_OUT_MS);

    return () => window.clearTimeout(timer);
  }, [visible, mounted]);

  // Bloqueia o scroll da página principal enquanto o ecrã de sincronização está visível
  useEffect(() => {
    if (!mounted) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [mounted]);

  const applyIframeState = () => {
    try {
      const win = iframeRef.current?.contentWindow as
        | (Window & {
            setStatus?: (text: string) => void;
            setProgress?: (value: number | null) => void;
          })
        | null
        | undefined;
      if (!win) return;
      if (typeof win.setStatus === 'function' && statusText) {
        win.setStatus(statusText);
      }
      if (typeof win.setProgress === 'function') {
        win.setProgress(progress);
      }
    } catch {
      // Ignora caso o iframe ainda não esteja pronto
    }
  };

  useEffect(() => {
    if (!mounted) return;
    applyIframeState();
  }, [mounted, statusText, progress]);

  if (!mounted || typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="renco-sync-vignette"
      aria-label={t('shell.rencoSyncing')}
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[99990] w-full h-full m-0 p-0 overflow-hidden bg-[#0b0b10] select-none pointer-events-auto touch-none will-change-[opacity] transition-opacity duration-[350ms] ease-out ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <iframe
        ref={iframeRef}
        srcDoc={syncVignetteHtml}
        title={t('shell.rencoSyncing')}
        onLoad={applyIframeState}
        className="w-full h-full border-0 block bg-[#0b0b10] overflow-hidden pointer-events-none"
      />
    </div>,
    document.body
  );
};
