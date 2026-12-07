import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import vignetteHtml from '../assets/rencoVinheta.html?raw';
import { useLanguage } from '../i18n/LanguageContext';

const FALLBACK_DURATION_MS = 5500;
const FADE_OUT_MS = 500;

export const SplashVignette: React.FC = () => {
  const { t } = useLanguage();
  const [visible, setVisible] = useState(true);
  const [fadingOut, setFadingOut] = useState(false);
  const startedFadeRef = useRef(false);

  // Bloqueia o scroll da página principal enquanto a vinheta está ativa
  useEffect(() => {
    if (!visible) return;
    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';

    return () => {
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
    };
  }, [visible]);

  // Remove a vinheta após o fade-out de 500 ms
  useEffect(() => {
    if (!fadingOut) return;
    const unmountTimer = window.setTimeout(() => {
      setVisible(false);
    }, FADE_OUT_MS);
    return () => window.clearTimeout(unmountTimer);
  }, [fadingOut]);

  // Temporizador de 5,5 s + suporte a eventual postMessage de conclusão
  useEffect(() => {
    if (!visible || fadingOut) return;

    const startFadeOut = () => {
      if (startedFadeRef.current) return;
      startedFadeRef.current = true;
      setFadingOut(true);
    };

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (
        data === 'vignette:ended' ||
        data === 'splash:ended' ||
        (data && typeof data === 'object' && (data.type === 'vignette:ended' || data.type === 'splash:ended'))
      ) {
        startFadeOut();
      }
    };

    window.addEventListener('message', handleMessage);
    const timer = window.setTimeout(startFadeOut, FALLBACK_DURATION_MS);

    return () => {
      window.removeEventListener('message', handleMessage);
      window.clearTimeout(timer);
    };
  }, [visible, fadingOut]);

  if (!visible || typeof document === 'undefined') return null;

  return createPortal(
    <div
      id="renco-splash-vignette"
      aria-label={t('shell.rencoSplashVignette')}
      onClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      className={`fixed inset-0 z-[99999] w-full h-full m-0 p-0 overflow-hidden bg-[#0b0b10] select-none pointer-events-auto touch-none will-change-[opacity] transition-opacity duration-500 ease-out ${
        fadingOut ? 'opacity-0' : 'opacity-100'
      }`}
    >
      <iframe
        srcDoc={vignetteHtml}
        title={t('shell.rencoVignette')}
        className="w-full h-full border-0 block bg-[#0b0b10] overflow-hidden pointer-events-none"
      />
    </div>,
    document.body
  );
};
