import React, { useCallback, useEffect, useRef, useState } from 'react';
import loaderHtml from '../assets/rencoCarregamento.html?raw';
import { useLanguage } from '../i18n/LanguageContext';

interface NavigationLoaderProps {
  visible: boolean;
}

const FADE_OUT_MS = 260;

/**
 * Overlay de carregamento restrito apenas à área de conteúdo da página
 * (mantém Sidebar, Topbar e BottomNav totalmente visíveis e acessíveis).
 */
export const NavigationLoader: React.FC<NavigationLoaderProps> = ({ visible }) => {
  const { t } = useLanguage();
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;
  const [renderedVisible, setRenderedVisible] = useState(visible);

  const syncIframeVisibility = useCallback((isShown: boolean) => {
    try {
      const win = iframeRef.current?.contentWindow as
        | (Window & {
            showLoader?: () => void;
            hideLoader?: () => void;
          })
        | null
        | undefined;
      if (!win) return;
      if (isShown) {
        win.showLoader?.();
      } else {
        win.hideLoader?.();
      }
    } catch {
      // Ignora caso o iframe ainda não tenha carregado
    }
  }, []);

  useEffect(() => {
    syncIframeVisibility(visible);
    if (visible) {
      setRenderedVisible(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setRenderedVisible(false);
    }, FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [visible, syncIframeVisibility]);

  return (
    <div
      id="renco-navigation-loader"
      aria-hidden={!visible}
      onClick={(e) => {
        if (visible) e.stopPropagation();
      }}
      onTouchStart={(e) => {
        if (visible) e.stopPropagation();
      }}
      className={`absolute inset-0 z-20 w-full min-h-full bg-[#0b0b10] select-none will-change-[opacity] transition-opacity duration-[250ms] ease-out ${
        visible
          ? 'opacity-100 visible pointer-events-auto'
          : renderedVisible
          ? 'opacity-0 visible pointer-events-none'
          : 'opacity-0 invisible pointer-events-none'
      }`}
    >
      <div className="sticky top-14 sm:top-16 w-full h-[calc(100dvh-7.5rem)] sm:h-[calc(100dvh-8.5rem)] lg:h-[calc(100dvh-4rem)] overflow-hidden">
        <iframe
          ref={iframeRef}
          srcDoc={loaderHtml}
          title={t('shell.rencoLoading')}
          onLoad={() => syncIframeVisibility(visibleRef.current)}
          className="w-full h-full border-0 block bg-transparent overflow-hidden pointer-events-none"
        />
      </div>
    </div>
  );
};

interface RouteSuspenseFallbackProps {
  onPendingChange: (pending: boolean) => void;
}

/**
 * Componente leve usado como fallback do React.Suspense para manter o
 * NavigationLoader ativo durante o carregamento de qualquer vista lazy.
 */
export const RouteSuspenseFallback: React.FC<RouteSuspenseFallbackProps> = ({
  onPendingChange,
}) => {
  useEffect(() => {
    onPendingChange(true);
    return () => {
      onPendingChange(false);
    };
  }, [onPendingChange]);

  return <div className="min-h-[60vh] w-full" aria-busy="true" />;
};
