import React from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';
import { getActiveTranslation } from '../i18n/LanguageContext';

interface Props {
  children: React.ReactNode;
  fallbackTitle?: string;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class SectionErrorBoundary extends React.Component<Props, State> {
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
    console.warn(`[SESSION] motivo: erro isolado na secção (${this.props.fallbackTitle || 'módulo'}) - sessão preservada`, error, errorInfo);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-800/40 rounded-2xl p-6 text-center space-y-3">
          <div className="w-10 h-10 bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-400 rounded-full flex items-center justify-center mx-auto">
            <AlertCircle className="w-5 h-5" />
          </div>
          <h4 className="text-sm font-bold text-amber-900 dark:text-amber-200">
            {this.props.fallbackTitle || getActiveTranslation('error.sectionTitle')}
          </h4>
          <p className="text-xs text-amber-800/80 dark:text-amber-300/80 max-w-md mx-auto">
            {getActiveTranslation('error.sectionDesc')}
          </p>
          {this.state.error?.message && (
            <p className="text-[11px] font-mono text-amber-900/60 dark:text-amber-400/60 max-w-sm mx-auto truncate">
              {this.state.error.message}
            </p>
          )}
          <button
            type="button"
            onClick={this.handleRetry}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-xs font-semibold shadow-xs transition cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{getActiveTranslation('error.reloadSection')}</span>
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
