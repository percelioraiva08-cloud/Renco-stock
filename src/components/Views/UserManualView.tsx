import React, { useState } from 'react';
import {
  BookOpen,
  Download,
  Printer,
  CheckCircle2,
  HelpCircle,
  LayoutGrid,
  Boxes,
  ArrowDownLeft,
  ArrowUpRight,
  FileText,
  Truck,
  ShieldCheck,
  Zap,
  Info,
  Search,
  SlidersHorizontal,
  ChevronRight,
  Sparkles,
  Target,
  FileCheck2,
  AlertTriangle,
  RefreshCw,
  Layers,
} from 'lucide-react';
import { generateUserManualPdf } from '../../utils/userManualPdfExport';
import { useLanguage } from '../../i18n/LanguageContext';

interface UserManualViewProps {
  onOpenEntrada?: () => void;
  onOpenSaida?: () => void;
}

export const UserManualView: React.FC<UserManualViewProps> = ({
  onOpenEntrada,
  onOpenSaida,
}) => {
  const { t } = useLanguage();
  const [activeStepFilter, setActiveStepFilter] = useState<string>('ALL');

  const steps = [
    {
      id: 'dashboard',
      stepNum: '1',
      title: t('b4b.manualDashboardTitle'),
      category: 'Visão Geral',
      categoryLabel: t('manual.cat.overview'),
      badgeColor: 'bg-blue-500/10 text-blue-400 border-blue-500/30',
      description: t('b4b.manualDashDesc'),
      highlights: [
        t('manual.h1_1'),
        t('manual.h1_2'),
        t('manual.h1_3'),
        t('manual.h1_4'),
      ],
      mockup: {
        title: t('b4b.manualDashScreenCaption'),
        subtitle: t('b4b.realtimeAutoAlertsTitle'),
        type: 'dashboard',
      },
    },
    {
      id: 'inventory',
      stepNum: '2',
      title: t('b4b.consultStockManualTitle'),
      category: 'Inventário',
      categoryLabel: t('manual.cat.inventory'),
      badgeColor: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30',
      description: t('b4b.invTabHelpDesc'),
      highlights: [
        t('manual.h2_1'),
        t('manual.h2_2'),
        t('manual.h2_3'),
        t('manual.h2_4'),
      ],
      mockup: {
        title: t('b4b.masterInvTableManual'),
        subtitle: t('b4b.manualInvTitle'),
        type: 'inventory',
      },
    },
    {
      id: 'saidas',
      stepNum: '3',
      title: t('b4b.manualOutStepTitle'),
      category: 'Movimentos',
      categoryLabel: t('manual.cat.movements'),
      badgeColor: 'bg-amber-500/10 text-amber-400 border-amber-500/30',
      description: t('b4b.manualOutDesc'),
      highlights: [
        t('manual.h3_1'),
        t('manual.h3_2'),
        t('manual.h3_3'),
        t('manual.h3_4'),
      ],
      mockup: {
        title: t('b4b.manualOutModalTitle'),
        subtitle: t('b4b.maintPersistenceNote'),
        type: 'saida',
      },
    },
    {
      id: 'entradas',
      stepNum: '4',
      title: t('b4b.manualInStepTitle'),
      category: 'Movimentos',
      categoryLabel: t('manual.cat.movements'),
      badgeColor: 'bg-teal-500/10 text-teal-400 border-teal-500/30',
      description: t('b4b.manualInDesc'),
      highlights: [
        t('manual.h4_1'),
        t('manual.h4_2'),
        t('manual.h4_3'),
        t('manual.h4_4'),
      ],
      mockup: {
        title: t('b4b.manualInModalTitle'),
        subtitle: t('b4b.manualInValidationSub'),
        type: 'entrada',
      },
    },
    {
      id: 'rda',
      stepNum: '5',
      title: t('b4b.manualRdaTitle'),
      category: 'Requisições',
      categoryLabel: t('manual.cat.requests'),
      badgeColor: 'bg-purple-500/10 text-purple-400 border-purple-500/30',
      description: t('b4b.rdaLifecycleDesc'),
      highlights: [
        t('manual.h5_1'),
        t('manual.h5_2'),
        t('manual.h5_3'),
        t('manual.h5_4'),
      ],
      mockup: {
        title: t('b4b.rdaFieldEditScopeTitle'),
        subtitle: t('b4b.poSupplierSyncTitle'),
        type: 'rda',
      },
    },
    {
      id: 'transfers',
      stepNum: '6',
      title: t('b4b.interWhTransfersTitle'),
      category: 'Logística',
      categoryLabel: t('manual.cat.logistics'),
      badgeColor: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/30',
      description: t('b4b.manualTransferDesc'),
      highlights: [
        t('manual.h6_1'),
        t('manual.h6_2'),
        t('manual.h6_3'),
        t('manual.h6_4'),
      ],
      mockup: {
        title: t('b4b.interWhTransferSys'),
        subtitle: t('b4b.manualTransferSub'),
        type: 'transfer',
      },
    },
  ];

  const filteredSteps = activeStepFilter === 'ALL'
    ? steps
    : steps.filter(s => s.category.toUpperCase() === activeStepFilter.toUpperCase());

  return (
    <div className="space-y-6 pb-12">
      {/* Top Banner Hero */}
      <div className="relative overflow-hidden rounded-3xl bg-slate-900 border border-slate-800 p-6 sm:p-8 text-white shadow-2xl">
        <div className="absolute -right-16 -top-16 w-64 h-64 rounded-full bg-orange-600/20 blur-3xl pointer-events-none" />
        <div className="absolute -left-16 -bottom-16 w-64 h-64 rounded-full bg-blue-600/20 blur-3xl pointer-events-none" />

        <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-3 max-w-2xl">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-orange-500/20 border border-orange-500/30 text-orange-400 text-xs font-semibold tracking-wide">
              <BookOpen className="w-3.5 h-3.5" />
              <span>{t('b4b.officialDocCaps')}</span>
            </div>
            <h1 className="text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-white">
              {t('shell.userManual')}</h1>
            <p className="text-slate-300 text-sm sm:text-base leading-relaxed">
              {t('b4b.manualIntroDesc')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => generateUserManualPdf()}
              className="inline-flex items-center gap-2.5 px-5 py-3 rounded-2xl bg-gradient-to-r from-orange-500 to-amber-600 hover:from-orange-600 hover:to-amber-700 text-white font-bold shadow-lg shadow-orange-500/25 hover:shadow-orange-500/40 transition-all duration-200 active:scale-95 text-sm cursor-pointer"
            >
              <Download className="w-5 h-5" />
              <span>{t('b4a.downloadManualPdf')}</span>
            </button>
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-semibold transition-all text-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>{t('table.print')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center justify-between gap-4 overflow-x-auto pb-2 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-2 min-w-max">
          {[
            { id: 'ALL', label: t('b4b.allSteps1to6') },
            { id: 'Visão Geral', label: t('b4b.sec1Overview') },
            { id: 'Inventário', label: t('b4b.sec2Inventory') },
            { id: 'Movimentos', label: t('b4b.sec34InOut') },
            { id: 'Requisições', label: t('b4b.sec5RdaPo') },
            { id: 'Logística', label: t('b4b.sec6Transfers') },
          ].map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveStepFilter(tab.id)}
              className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                activeStepFilter === tab.id
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 shadow-md'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Step by Step Cards */}
      <div className="space-y-10">
        {filteredSteps.map((step) => (
          <div
            key={step.id}
            id={`step-${step.id}`}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 sm:p-8 shadow-xl space-y-6"
          >
            {/* Step Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800 pb-5">
              <div className="flex items-start gap-3.5">
                <span className="flex-shrink-0 w-10 h-10 rounded-2xl bg-orange-600 text-white font-extrabold text-lg flex items-center justify-center shadow-md">
                  {step.stepNum}
                </span>
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-bold border ${step.badgeColor}`}>
                      {step.categoryLabel}
                    </span>
                    <span className="text-xs text-slate-400 font-mono">{t('b4b.rencoStepCaps')} {step.stepNum}</span>
                  </div>
                  <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-1">
                    {step.title}
                  </h2>
                </div>
              </div>

              {step.id === 'saidas' && onOpenSaida && (
                <button
                  onClick={onOpenSaida}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-bold text-xs shadow-md transition cursor-pointer self-start sm:self-auto"
                >
                  <ArrowUpRight className="w-4 h-4" />
                  <span>{t('b4b.tryOutboundInApp')}</span>
                </button>
              )}

              {step.id === 'entradas' && onOpenEntrada && (
                <button
                  onClick={onOpenEntrada}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-md transition cursor-pointer self-start sm:self-auto"
                >
                  <ArrowDownLeft className="w-4 h-4" />
                  <span>{t('b4b.tryInboundInApp')}</span>
                </button>
              )}
            </div>

            {/* Description & Highlights */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              <div className="lg:col-span-1 space-y-4">
                <p className="text-slate-600 dark:text-slate-300 text-sm leading-relaxed">
                  {step.description}
                </p>

                <div className="bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800/80 rounded-2xl p-4 space-y-2.5">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    <span>{t('b4b.keyPointsRules')}</span>
                  </h4>
                  <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                    {step.highlights.map((h, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <ChevronRight className="w-3.5 h-3.5 text-orange-500 flex-shrink-0 mt-0.5" />
                        <span>{h}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              {/* Visual Interactive UI Screenshot / Mockup Container */}
              <div className="lg:col-span-2">
                <div className="border-2 border-slate-800/90 rounded-2xl bg-slate-950 overflow-hidden shadow-2xl text-slate-200">
                  {/* Mockup Window Header */}
                  <div className="bg-slate-900 border-b border-slate-800 px-4 py-3 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <div className="flex gap-1.5">
                        <span className="w-3 h-3 rounded-full bg-red-500/80 inline-block" />
                        <span className="w-3 h-3 rounded-full bg-yellow-500/80 inline-block" />
                        <span className="w-3 h-3 rounded-full bg-green-500/80 inline-block" />
                      </div>
                      <span className="text-xs font-mono text-slate-400 ml-2 truncate">
                        renco-app.internal // {step.mockup.title}
                      </span>
                    </div>
                    <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-orange-500/20 text-orange-400 border border-orange-500/30">
                      {t('b4b.appScreenshotCaps')}</span>
                  </div>

                  {/* Render Visual UI Mockup Illustration depending on type */}
                  <div className="p-4 sm:p-6 bg-[#0b1220]">
                    {step.mockup.type === 'dashboard' && <MockupDashboard />}
                    {step.mockup.type === 'inventory' && <MockupInventory />}
                    {step.mockup.type === 'saida' && <MockupSaida />}
                    {step.mockup.type === 'entrada' && <MockupEntrada />}
                    {step.mockup.type === 'rda' && <MockupRda />}
                    {step.mockup.type === 'transfer' && <MockupTransfer />}
                  </div>

                  {/* Caption */}
                  <div className="bg-slate-900/90 border-t border-slate-800 px-4 py-2.5 text-xs text-slate-400 flex items-center justify-between">
                    <span>📷 {step.mockup.subtitle}</span>
                    <span className="text-emerald-400 font-semibold">{t('b4b.realRencoUiCheck')}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Quick FAQ & Tips Card */}
      <div className="bg-gradient-to-br from-slate-900 to-slate-950 border border-slate-800 rounded-3xl p-6 sm:p-8 text-slate-300 shadow-2xl space-y-4">
        <div className="flex items-center gap-3 border-b border-slate-800 pb-4">
          <Sparkles className="w-6 h-6 text-orange-400" />
          <h3 className="text-lg font-bold text-white">{t('b4b.dailyTipsTitle')}</h3>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-1.5">
            <p className="font-bold text-orange-400 flex items-center gap-1.5">
              <Zap className="w-4 h-4" />
              <span>{t('b4b.step1ExactPnSearch')}</span>
            </p>
            <p className="text-slate-400">
              {t('b4b.avoidDupSearchTip')}</p>
          </div>
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-1.5">
            <p className="font-bold text-emerald-400 flex items-center gap-1.5">
              <RefreshCw className="w-4 h-4" />
              <span>{t('b4b.step2SyncOffline')}</span>
            </p>
            <p className="text-slate-400">
              {t('b4b.offlineFallbackTip')}</p>
          </div>
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-1.5">
            <p className="font-bold text-blue-400 flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4" />
              <span>{t('b4b.step3PasswordSession')}</span>
            </p>
            <p className="text-slate-400">
              {t('b4b.passwordSessionDesc')}</p>
          </div>
        </div>
      </div>
    </div>
  );
};

/* =========================================================================
   COMPONENTES ILUSTRATIVOS DE TELAS DO APP (MOCKUPS INTERATIVOS DE ECRÃ)
   ========================================================================= */

function MockupDashboard() {
  const { t } = useLanguage();
  return (
    <div className="space-y-4 text-xs font-sans">
      {/* Topbar Mock */}
      <div className="flex items-center justify-between bg-slate-900 p-2.5 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2">
          <span className="font-bold text-orange-500">{t('b4b.rencoWarehouseCaps')}</span>
          <span className="bg-slate-800 px-2 py-0.5 rounded text-[10px] text-slate-300">PEMBA</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 px-2 py-0.5 rounded text-[10px] font-bold">
            {t('b4b.dotSheetsOnline')}</span>
          <span className="text-slate-400 text-[10px]">{t('b4b.sampleUserPercilio')}</span>
        </div>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-3 gap-3">
        <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
          <p className="text-[10px] text-slate-400 uppercase font-semibold">{t('b4b.stockValUsd')}</p>
          <p className="text-lg font-extrabold text-white">$ 148,250.00</p>
          <p className="text-[10px] text-emerald-400">{t('b4b.sample1240Items')}</p>
        </div>
        <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-1">
          <p className="text-[10px] text-slate-400 uppercase font-semibold">{t('b4b.monthlyOutbounds')}</p>
          <p className="text-lg font-extrabold text-orange-400">{t('b4b.items342')}</p>
          <p className="text-[10px] text-slate-400">{t('b4b.maintWoImputation')}</p>
        </div>
        <div className="bg-slate-900/90 p-3 rounded-xl border border-red-900/50 space-y-1">
          <p className="text-[10px] text-red-400 uppercase font-semibold">{t('b4b.lowStockAlert')}</p>
          <p className="text-lg font-extrabold text-red-400">{t('b4b.items12')}</p>
          <p className="text-[10px] text-red-300">{t('b4b.needsProcurement')}</p>
        </div>
      </div>

      {/* Mini Flow Chart Mock */}
      <div className="bg-slate-900/90 p-3 rounded-xl border border-slate-800 space-y-2">
        <div className="flex items-center justify-between text-[11px] font-bold">
          <span className="text-slate-300">{t('b4b.weeklyInOutFlow')}</span>
          <span className="text-slate-500 text-[10px]">{t('b4b.pembaCentralWh')}</span>
        </div>
        <div className="h-16 flex items-end justify-between gap-2 pt-2 border-b border-slate-800 px-2">
          {[40, 65, 30, 85, 50, 90, 70].map((h, i) => (
            <div key={i} className="flex-1 flex items-end justify-center gap-1 h-full">
              <div style={{ height: `${h}%` }} className="w-2.5 bg-emerald-500 rounded-t" />
              <div style={{ height: `${h * 0.7}%` }} className="w-2.5 bg-orange-500 rounded-t" />
            </div>
          ))}
        </div>
        <div className="flex items-center justify-between text-[9px] text-slate-500">
          <span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>{t('b4b.satShort')}</span><span>Dom</span>
        </div>
      </div>
    </div>
  );
}

function MockupInventory() {
  const { t } = useLanguage();
  return (
    <div className="space-y-3 text-xs font-sans">
      <div className="flex items-center justify-between bg-slate-900 p-2 rounded-xl border border-slate-800">
        <div className="flex items-center gap-2 flex-1">
          <div className="bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-700 text-slate-300 flex items-center gap-2 flex-1">
            <Search className="w-3.5 h-3.5 text-slate-400" />
            <span className="text-slate-400">{t('b4b.searchPnOilPh')}</span>
          </div>
        </div>
        <span className="bg-orange-600 px-3 py-1.5 rounded-lg font-bold text-white text-[11px] ml-2">
          {t('b4b.plusNewItem')}</span>
      </div>

      {/* Table Mock */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden">
        <table className="w-full text-left text-[11px]">
          <thead className="bg-slate-800/80 text-slate-400 font-semibold border-b border-slate-700">
            <tr>
              <th className="p-2">{t('b4a.partNumber')}</th>
              <th className="p-2">{t('audit.description')}</th>
              <th className="p-2">{t('b4b.qtyStockDot')}</th>
              <th className="p-2">{t('b4b.shelf')}</th>
              <th className="p-2 text-right">{t('b4b.quickActions')}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800 text-slate-300">
            <tr>
              <td className="p-2 font-mono text-orange-400 font-bold">CAT-1R0716</td>
              <td className="p-2">{t('b4b.sampleOilFilterDesc')}</td>
              <td className="p-2 font-bold text-emerald-400">{t('b4b.units48')}</td>
              <td className="p-2 text-slate-400">PRAT-A-04</td>
              <td className="p-2 text-right space-x-1">
                <span className="px-2 py-1 rounded bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                  {t('b4b.plusInbound')}</span>
                <span className="px-2 py-1 rounded bg-orange-600/30 text-orange-300 border border-orange-500/30 text-[10px] font-bold">
                  {t('b4b.minusOutbound')}</span>
              </td>
            </tr>
            <tr>
              <td className="p-2 font-mono text-orange-400 font-bold">SKF-6205-2RS</td>
              <td className="p-2">{t('b4b.sampleSkfBearing')}</td>
              <td className="p-2 font-bold text-amber-400">{t('b4b.units3Critical')}</td>
              <td className="p-2 text-slate-400">PRAT-B-12</td>
              <td className="p-2 text-right space-x-1">
                <span className="px-2 py-1 rounded bg-emerald-600/30 text-emerald-300 border border-emerald-500/30 text-[10px] font-bold">
                  {t('b4b.plusInbound')}</span>
                <span className="px-2 py-1 rounded bg-orange-600/30 text-orange-300 border border-orange-500/30 text-[10px] font-bold">
                  {t('b4b.minusOutbound')}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MockupSaida() {
  const { t } = useLanguage();
  return (
    <div className="p-4 bg-slate-900 rounded-2xl border-2 border-orange-500/50 shadow-xl space-y-3 font-sans text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <span className="font-extrabold text-orange-400 text-sm flex items-center gap-1.5">
          <ArrowUpRight className="w-4 h-4" />
          {t('b4b.recordOutCaps')}</span>
        <span className="bg-orange-500/20 text-orange-300 border border-orange-500/40 px-2 py-0.5 rounded text-[10px]">
          {t('b4b.activeForm')}</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('b4b.pnItem')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-white font-mono font-bold">
            {t('b4b.catOilFilterSample')}</div>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('b4b.qtyToWithdraw')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-orange-400 font-bold">
            {t('b4b.units2')}</div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2.5 bg-orange-950/30 p-2.5 rounded-xl border border-orange-600/40">
        <div className="space-y-1">
          <label className="text-[10px] text-orange-300 font-bold uppercase">
            {t('ops.maintTypeColUFull')}</label>
          <div className="p-2 bg-slate-950 rounded border border-orange-500 text-white font-semibold">
            {t('b4b.dotMPrev')}</div>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] text-orange-300 font-bold uppercase">
            {t('b4b.workOrderColB')}</label>
          <div className="p-2 bg-slate-950 rounded border border-orange-500 text-white font-mono font-bold">
            OT-89021-PEMBA
          </div>
        </div>
      </div>

      <div className="flex justify-end gap-2 pt-1">
        <span className="px-3 py-1.5 rounded bg-slate-800 text-slate-300 font-semibold text-[10px]">
          {t('common.cancel')}</span>
        <span className="px-4 py-1.5 rounded bg-orange-600 text-white font-bold text-[10px] shadow">
          {t('b4b.confirmDeductStock')}</span>
      </div>
    </div>
  );
}

function MockupEntrada() {
  const { t } = useLanguage();
  return (
    <div className="p-4 bg-slate-900 rounded-2xl border-2 border-emerald-500/50 shadow-xl space-y-3 font-sans text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <span className="font-extrabold text-emerald-400 text-sm flex items-center gap-1.5">
          <ArrowDownLeft className="w-4 h-4" />
          {t('b4b.recordInCaps')}</span>
        <span className="bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 px-2 py-0.5 rounded text-[10px]">
          {t('b4b.procurement')}</span>
      </div>

      <div className="grid grid-cols-2 gap-2.5">
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('b4b.deliveryNoteInvoiceNum')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-white font-mono">
            GR-2026-99012
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('inv.supplier')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-white">
            CATERPILLAR MOÇAMBIQUE
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('ops.entryQty')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-emerald-400 font-bold">
            {t('b4b.plus24Units')}</div>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('b4b.unitPriceUsd')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-white font-mono">
            $ 45.00
          </div>
        </div>
        <div className="space-y-1">
          <label className="text-[10px] text-slate-400 font-semibold">{t('b4b.destShelf')}</label>
          <div className="p-2 bg-slate-800 rounded border border-slate-700 text-white">
            PRAT-A-04
          </div>
        </div>
      </div>
    </div>
  );
}

function MockupRda() {
  const { t } = useLanguage();
  return (
    <div className="p-4 bg-slate-900 rounded-2xl border-2 border-purple-500/50 shadow-xl space-y-3 font-sans text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <span className="font-extrabold text-purple-400 text-sm flex items-center gap-1.5">
          <Target className="w-4 h-4" />
          {t('b4b.rdaEditPanelPoScopeCaps')}</span>
        <span className="bg-purple-500/20 text-purple-300 border border-purple-500/40 px-2 py-0.5 rounded text-[10px]">
          RDA #PB00124
        </span>
      </div>

      {/* Scope selector UI mockup */}
      <div className="bg-blue-950/60 border-2 border-blue-500/80 rounded-xl p-3 space-y-2">
        <div className="flex items-center justify-between border-b border-blue-800 pb-1.5">
          <span className="font-bold text-blue-300 text-[11px]">
            {t('b4b.poHeaderApplyOption')}</span>
          <span className="text-[9px] bg-blue-500/30 text-blue-200 px-2 py-0.5 rounded">{t('b4b.newFeatureCaps')}</span>
        </div>
        <p className="text-[10px] text-slate-300">
          {t('b4b.chooseApplyPoData')}</p>

        <div className="grid grid-cols-2 gap-2 text-[10px]">
          <div className="p-2 rounded bg-slate-900 border border-slate-700 text-slate-300 flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full border border-slate-500" />
            <span>{t('b4b.onlySelectedItem')}</span>
          </div>
          <div className="p-2 rounded bg-blue-600 text-white font-bold flex items-center gap-1.5 shadow">
            <span className="w-2.5 h-2.5 rounded-full bg-white" />
            <span>{t('b4b.syncAllRdaItems')}</span>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 text-[10px]">
        <div>
          <span className="text-slate-400">{t('b4b.poNumColon')}</span>
          <div className="p-1.5 bg-slate-800 rounded text-white font-mono">PO-89022</div>
        </div>
        <div>
          <span className="text-slate-400">{t('entradas.supplier')}</span>
          <div className="p-1.5 bg-slate-800 rounded text-white">MANTRAC MOÇAMBIQUE</div>
        </div>
        <div>
          <span className="text-slate-400">Purchase Site:</span>
          <div className="p-1.5 bg-slate-800 rounded text-white">MAPUTO HEAD OFFICE</div>
        </div>
      </div>
    </div>
  );
}

function MockupTransfer() {
  const { t } = useLanguage();
  return (
    <div className="p-4 bg-slate-900 rounded-2xl border-2 border-indigo-500/50 shadow-xl space-y-3 font-sans text-xs">
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <span className="font-extrabold text-indigo-400 text-sm flex items-center gap-1.5">
          <Truck className="w-4 h-4" />
          {t('b4b.interWhTransferCaps')}</span>
        <span className="bg-indigo-500/20 text-indigo-300 border border-indigo-500/40 px-2 py-0.5 rounded text-[10px]">
          {t('b4b.internalLogistics')}</span>
      </div>

      <div className="grid grid-cols-2 gap-3 items-center bg-slate-950 p-3 rounded-xl border border-slate-800">
        <div className="space-y-1 text-center border-r border-slate-800 pr-2">
          <p className="text-[10px] text-slate-400 font-semibold">{t('b4b.originWarehouse')}</p>
          <p className="font-bold text-orange-400 text-sm">PEMBA CENTRAL</p>
          <p className="text-[9px] text-slate-500">{t('b4b.sampleCurrentStock50')}</p>
        </div>
        <div className="space-y-1 text-center pl-2">
          <p className="text-[10px] text-slate-400 font-semibold">{t('b4b.destWarehouse')}</p>
          <p className="font-bold text-emerald-400 text-sm">AFUNGI CAMP</p>
          <p className="text-[9px] text-slate-500">{t('b4b.qtyTransferSample')}</p>
        </div>
      </div>
    </div>
  );
}
