import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';
import { getActiveTranslation } from '../i18n/LanguageContext';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('[SESSION] motivo: erro de interface capturado pelo ErrorBoundary (cache e sessão preservados):', error, errorInfo);
  }

  private handleRecoverSection = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleReloadOnly = () => {
    console.log('[SESSION] motivo: erro - recarregamento solicitado pelo utilizador');
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  private handleExplicitCacheReset = () => {
    console.log('[SESSION] motivo: erro - limpeza manual de cache local solicitada pelo utilizador');
    try {
      localStorage.removeItem('renco_database_cache_v2');
      localStorage.removeItem('renco_fixed_master_db_v2');
      localStorage.removeItem('renco_pemba_stock_database_v2');
      localStorage.removeItem('renco_pemba_fixed_database_v2');
      if (typeof window !== 'undefined' && window.indexedDB) {
        window.indexedDB.deleteDatabase('renco_stock_db_v2');
      }
    } catch {}
    this.setState({ hasError: false, error: null });
    window.location.href = window.location.pathname;
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-100 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-2xl p-6 shadow-xl border border-slate-200 text-center space-y-4">
            <div className="w-14 h-14 bg-amber-100 text-amber-600 rounded-full flex items-center justify-center mx-auto">
              <AlertTriangle className="w-8 h-8" />
            </div>
            <h2 className="text-lg font-bold text-slate-900">
              {getActiveTranslation('error.boundaryTitle')}
            </h2>
            <p className="text-xs text-slate-600 leading-relaxed">
              {getActiveTranslation('error.boundaryDesc')}
            </p>
            {this.state.error && (
              <div className="bg-slate-50 p-2.5 rounded-lg text-left text-[11px] font-mono text-slate-500 overflow-x-auto border border-slate-200 max-h-32">
                {this.state.error.message}
              </div>
            )}
            <div className="space-y-2 pt-2">
              <button
                type="button"
                onClick={this.handleRecoverSection}
                className="w-full py-2.5 px-4 bg-blue-600 hover:bg-blue-700 active:bg-blue-800 text-white rounded-xl font-semibold text-xs flex items-center justify-center gap-2 shadow-sm transition cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>{getActiveTranslation('error.restoreSection')}</span>
              </button>
              <button
                type="button"
                onClick={this.handleReloadOnly}
                className="w-full py-2 px-4 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-medium text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <span>{getActiveTranslation('error.restoreReload')}</span>
              </button>
              <button
                type="button"
                onClick={this.handleExplicitCacheReset}
                className="w-full py-2 px-4 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 rounded-xl font-medium text-xs flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <span>{getActiveTranslation('error.clearCacheReload')}</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
