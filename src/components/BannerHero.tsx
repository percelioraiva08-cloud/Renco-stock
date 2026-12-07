import { getActiveLocale } from '../i18n/formatters';
import React from 'react';
import { Shield, Package, FileSpreadsheet, AlertTriangle, CloudOff, Droplet, Sparkles, RefreshCw } from 'lucide-react';
import { DashboardMetrics, UserRole, WarehouseContext } from '../types';
import { useLanguage } from '../i18n/LanguageContext';

interface BannerHeroProps {
  metrics: DashboardMetrics;
  lastSyncTime: string | null;
  userName: string;
  userRole: UserRole;
  warehouseContext?: WarehouseContext;
  onOpenSettings: () => void;
  onSync: () => void;
  onOpenImportExcel?: () => void;
  isSyncing: boolean;
  hasSheetsConfig: boolean;
  isOnline?: boolean;
  queueCount?: number;
  isFixedDatabase?: boolean;
  fixedFileName?: string;
  hasUpdateAvailable?: boolean;
  isApplyingUpdate?: boolean;
  onApplyUpdate?: () => void;
  hideMetrics?: boolean;
}

export const BannerHero: React.FC<BannerHeroProps> = React.memo(({
  metrics,
  lastSyncTime,
  userName,
  userRole,
  warehouseContext = 'PEMBA',
  onOpenSettings,
  onSync,
  onOpenImportExcel,
  isSyncing,
  hasSheetsConfig,
  isOnline = true,
  queueCount = 0,
  isFixedDatabase,
  fixedFileName,
  hasUpdateAvailable = false,
  isApplyingUpdate = false,
  onApplyUpdate,
  hideMetrics = false,
}) => {
  const { t, language } = useLanguage();
  const isGlobalStock = warehouseContext === 'ALL' || hideMetrics;
  const safeMetrics = metrics || {
    totalItems: 0,
    totalAvailable: 0,
    totalEntradas: 0,
    totalSaidas: 0,
    totalEntradasPecas: 0,
    totalEntradasLitros: 0,
    totalEntradasQtd: 0,
    totalSaidasPecas: 0,
    totalSaidasLitros: 0,
    totalSaidasQtd: 0,
    totalRDA: 0,
    totalRDACancelled: 0,
    stockZeroCount: 0,
    stockBaixoCount: 0,
    stockNormalCount: 0,
    stockOtimoCount: 0,
    totalValuationMZN: 0,
    totalValuationEUR: 0,
  };

  const formatDateTime = (iso: string | null) => {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      const locale = language === 'en' ? 'en-GB' : language === 'it' ? 'it-IT' : getActiveLocale();
      const day = String(d.getDate()).padStart(2, '0');
      const mon = d.toLocaleDateString(locale, { month: 'short' });
      const year = String(d.getFullYear()).slice(-2);
      const hours = String(d.getHours()).padStart(2, '0');
      const mins = String(d.getMinutes()).padStart(2, '0');
      return `${day}-${mon}-${year} ${hours}:${mins}`;
    } catch {
      return '—';
    }
  };

  const formatTimeOnly = (iso: string | null) => {
    if (!iso) return '—';
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return '—';
    }
  };

  const warehouseInfo = React.useMemo(() => {
    switch (warehouseContext) {
      case 'AFUNGI':
        return {
          badge: t('shell.rencoAfungiUpper'),
          subtitle: t('shell.headerAfungi'),
          heading: t('shell.bannerAfungi'),
          location: 'Afungi',
        };
      case 'MAPUTO':
        return {
          badge: t('shell.rencoMaputoUpper'),
          subtitle: t('shell.headerMaputo'),
          heading: t('shell.bannerMaputo'),
          location: 'Maputo',
        };
      case 'ALL':
        return {
          badge: t('shell.rencoMzWarehouseUpper'),
          subtitle: t('shell.headerMz'),
          heading: t('shell.bannerMz'),
          location: 'Moçambique',
        };
      case 'PEMBA':
      default:
        return {
          badge: t('banner.badgeRenco'),
          subtitle: t('banner.subtitle'),
          heading: t('banner.heading'),
          location: 'Pemba',
        };
    }
  }, [warehouseContext]);

  return (
    <div className="bg-gradient-to-r from-[#5a2107]/95 via-[#431703]/92 to-[#2d0e02]/95 backdrop-blur-xl rounded-2xl p-2.5 sm:p-4 text-white shadow-2xl shadow-black/25 relative overflow-hidden border border-white/15">
      {/* Slanted RENCO Watermark in Background */}
      <div className="absolute inset-0 flex items-center justify-center select-none pointer-events-none overflow-hidden">
        <span className="text-[75px] sm:text-[130px] lg:text-[170px] font-black italic tracking-tighter text-white/[0.06] transform -rotate-6 select-none whitespace-nowrap">
          RENCO
        </span>
      </div>



      <div className="relative z-10 space-y-2 sm:space-y-2.5">
        {/* Top Badges Row */}
        <div className="flex flex-wrap items-center justify-between gap-1 sm:gap-2">
          <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
            {/* Badge 1: RENCO • ARMAZÉM [LOCAL] */}
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 border border-white/20 text-orange-300 text-[9px] sm:text-[10px] font-bold shadow-xs">
              <Package className="w-2.5 h-2.5 text-orange-400" />
              <span>{warehouseInfo.badge}</span>
            </div>

            {/* Badge 2: WAREHOUSE MANAGER */}
            <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#facc15] text-black text-[9px] sm:text-[10px] font-black shadow-xs">
              <Shield className="w-2.5 h-2.5 text-black fill-black" />
              <span>{t('banner.badgeAdmin')}</span>
            </div>
          </div>

          {/* Badge 3 (Right): Sheets Status Badge or Fixed Database Badge */}
          <div className="flex items-center gap-1.5 flex-wrap">
            {hasUpdateAvailable && (
              <button
                type="button"
                id="banner-quick-update-btn"
                onClick={onApplyUpdate}
                disabled={isApplyingUpdate}
                className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-emerald-500 hover:bg-emerald-400 active:bg-emerald-600 text-slate-950 font-black text-[9px] sm:text-[10px] shadow-sm ring-2 ring-amber-300 animate-pulse transition cursor-pointer"
                title={t('shell.newFileBannerMsg')}
              >
                <Sparkles className="w-2.5 h-2.5 text-slate-950" />
                <RefreshCw className={`w-2.5 h-2.5 ${isApplyingUpdate ? 'animate-spin' : ''}`} />
                <span>{isApplyingUpdate ? t('settings.updating') : t('shell.newFileUpdateBtn')}</span>
              </button>
            )}

            {hasSheetsConfig && queueCount > 0 && (
              <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[9px] sm:text-[10px] font-black shadow-xs animate-pulse">
                <CloudOff className="w-2.5 h-2.5" />
                <span>{queueCount} {queueCount === 1 ? 'pendente' : 'pendentes'}</span>
              </div>
            )}

            {isFixedDatabase ? (
              userRole === 'ADMIN' ? (
                <button
                  type="button"
                  onClick={onOpenImportExcel || onOpenSettings}
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/40 border border-emerald-400/40 text-emerald-300 text-[9px] sm:text-[10px] shadow-xs hover:bg-black/60 transition cursor-pointer"
                  title={t('shell.permanentFileTooltip')}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <FileSpreadsheet className="w-3 h-3 text-emerald-400" />
                  <span className="font-semibold text-white truncate max-w-[120px] sm:max-w-[220px]">
                    {fixedFileName || t('banner.sheetsBadge')}
                  </span>
                  <span className="text-[8px] font-bold px-1.5 py-0.2 rounded bg-emerald-600 text-white uppercase tracking-wider">
                    FIXO
                  </span>
                </button>
              ) : (
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/40 border border-emerald-400/30 text-emerald-300 text-[9px] sm:text-[10px] shadow-xs select-none"
                  title={t('shell.masterDbRestricted')}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <FileSpreadsheet className="w-3 h-3 text-emerald-400" />
                  <span className="font-semibold text-white truncate max-w-[120px] sm:max-w-[220px]">
                    {fixedFileName || t('shell.permanentWarehouseFile')}
                  </span>
                  <span className="text-[8px] font-bold px-1.5 py-0.2 rounded bg-emerald-700 text-white uppercase tracking-wider">
                    ATIVO
                  </span>
                </div>
              )
            ) : (
              userRole === 'ADMIN' ? (
                <button
                  type="button"
                  onClick={hasSheetsConfig ? onSync : onOpenSettings}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-black/40 border border-white/20 text-white text-[9px] sm:text-[10px] shadow-xs hover:bg-black/60 transition cursor-pointer"
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${isSyncing ? 'bg-amber-400 animate-spin' : isOnline ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'}`}></span>
                  <FileSpreadsheet className={`w-2.5 h-2.5 ${isOnline ? 'text-emerald-400' : 'text-rose-400'}`} />
                  <span className="font-medium text-gray-200 truncate max-w-[120px] sm:max-w-none">
                    {!isOnline ? t('sidebar.sheetsOffline') : t('banner.sheetsBadge')}
                  </span>
                  <span className={`text-white text-[8px] font-bold px-1 rounded ml-0.5 ${isOnline ? 'bg-[#059669]' : 'bg-amber-600'}`}>
                    {hasSheetsConfig ? (isOnline ? 'ONLINE' : 'OFFLINE') : t('shell.importUpper')}
                  </span>
                </button>
              ) : (
                <div
                  className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-black/40 border border-white/20 text-gray-200 text-[9px] sm:text-[10px] shadow-xs select-none"
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
                  <FileSpreadsheet className="w-2.5 h-2.5 text-emerald-400" />
                  <span className="font-medium text-gray-200">{t('shell.activeBase')}</span>
                </div>
              )
            )}
          </div>
        </div>

        {/* Title Section */}
        <div className="space-y-0.5">
          <p className="text-[10px] sm:text-[11px] font-semibold tracking-wider text-orange-400 uppercase">
            {warehouseInfo.subtitle}
          </p>

          <h2 className="text-xs sm:text-sm lg:text-base font-bold tracking-tight text-white flex items-center gap-1.5 flex-wrap">
            <span>🏭</span>
            {warehouseInfo.heading}
          </h2>

          {/* Subtitle / Timestamp Info */}
          <div className="text-[9px] sm:text-[10px] text-gray-300 flex flex-wrap items-center gap-x-2 gap-y-0.5 opacity-90">
            <span>{t('banner.updated')}: <strong className="font-mono text-white">{formatDateTime(lastSyncTime)}</strong></span>
            <span>|</span>
            <span>{t('banner.location')}: <strong className="text-white">{warehouseInfo.location}</strong></span>
            <span>|</span>
            <span>{t('banner.user')}: <span className="font-medium text-white/90 text-[8.5px] sm:text-[9.5px]">{userName || 'Percélio Raiva'}</span></span>
          </div>
        </div>

        {/* Metric Boxes - Ocultado somente no stock global (ALL) conforme solicitado */}
        {!isGlobalStock && (
          <>
            {/* Subtle Horizontal Divider */}
            <div className="border-t border-white/15 pt-0.5" />

            {/* Metric Boxes - Formato compacto reduzido com separação estrita de Litros */}
            <div className="flex flex-wrap items-center gap-1 sm:gap-1.5 text-left">
              {/* Card 1: Itens em Stock */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate leading-tight">
                  {t('banner.metric.totalItems')}
                </p>
                <p className="text-[11px] font-mono font-bold text-white leading-none mt-0.5 truncate">
                  {safeMetrics.totalItems ?? 0}
                </p>
              </div>

              {/* Card 2: Disponível */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate leading-tight">
                  {t('banner.metric.available')}
                </p>
                <p className="text-[11px] font-mono font-bold text-[#10b981] leading-none mt-0.5 truncate">
                  {safeMetrics.totalAvailable ?? 0}
                </p>
              </div>

              {/* Card 3: Entradas Peças (UN) */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate leading-tight">
                  {t('banner.metric.totalEntradas')}
                </p>
                <p className="text-[11px] font-mono font-bold text-[#10b981] leading-none mt-0.5 truncate">
                  {safeMetrics.totalEntradasPecas ?? safeMetrics.totalEntradas ?? 0}
                </p>
              </div>

              {/* Card 4: Entradas Litros (L) */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-cyan-500/30 flex flex-col justify-center">
                <div className="flex items-center justify-between leading-tight">
                  <p className="text-[7.5px] text-cyan-200 font-semibold tracking-tight truncate">
                    {t('shell.entriesL')}</p>
                  <Droplet className="w-2 h-2 text-cyan-400 shrink-0" />
                </div>
                <p className="text-[11px] font-mono font-bold text-cyan-300 leading-none mt-0.5 truncate">
                  {safeMetrics.totalEntradasLitros !== undefined ? `${safeMetrics.totalEntradasLitros}L` : '0L'}
                </p>
              </div>

              {/* Card 5: Saídas Peças (UN) */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate leading-tight">
                  {t('banner.metric.totalSaidas')}
                </p>
                <p className="text-[11px] font-mono font-bold text-[#fbbf24] leading-none mt-0.5 truncate">
                  {safeMetrics.totalSaidasPecas ?? safeMetrics.totalSaidas ?? 0}
                </p>
              </div>

              {/* Card 6: Saídas Litros (L) */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-amber-500/30 flex flex-col justify-center">
                <div className="flex items-center justify-between leading-tight">
                  <p className="text-[7.5px] text-amber-200 font-semibold tracking-tight truncate">
                    {t('shell.exitsL')}</p>
                  <Droplet className="w-2 h-2 text-amber-400 shrink-0" />
                </div>
                <p className="text-[11px] font-mono font-bold text-amber-300 leading-none mt-0.5 truncate">
                  {safeMetrics.totalSaidasLitros !== undefined ? `${safeMetrics.totalSaidasLitros}L` : '0L'}
                </p>
              </div>

              {/* Card 7: Total RDA */}
              <div className="kpi-glass-card w-[78px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate leading-tight">
                  {t('banner.metric.totalRda')}
                </p>
                <div className="flex items-baseline gap-1 mt-0.5 leading-none">
                  <span className="text-[11px] font-mono font-bold text-[#60a5fa] leading-none">
                    {safeMetrics.totalRDA ?? 0}
                  </span>
                  <span className="text-[7.5px] font-mono text-gray-400">
                    ({safeMetrics.totalRDACancelled ?? 0}c)
                  </span>
                </div>
              </div>

              {/* Card 8: Stock Zero */}
              <div className="kpi-glass-card w-[66px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <div className="flex items-center justify-between gap-0.5 leading-tight">
                  <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate">
                    {t('banner.metric.stockZero')}
                  </p>
                  <AlertTriangle className="w-2 h-2 text-[#f87171] shrink-0" />
                </div>
                <p className="text-[11px] font-mono font-bold text-[#f87171] leading-none mt-0.5 truncate">
                  {safeMetrics.stockZeroCount ?? 0}
                </p>
              </div>

              {/* Card 9: Última Sincronização */}
              <div className="kpi-glass-card w-[110px] h-[33px] shrink-0 bg-black/40 backdrop-blur-md rounded-lg py-0.5 px-1.5 border border-white/15 flex flex-col justify-center">
                <p className="text-[7.5px] text-gray-300 font-semibold tracking-tight truncate leading-tight">
                  {t('banner.metric.lastSync')}
                </p>
                <p className="text-[9.5px] font-mono font-bold text-white leading-none mt-0.5 truncate">
                  {formatTimeOnly(lastSyncTime)}{' '}
                  <span className="text-[7.5px] font-normal text-gray-300">
                    ({formatDateTime(lastSyncTime)})
                  </span>
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
});
