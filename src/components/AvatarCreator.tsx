import React, { useState, useMemo } from 'react';
import {
  Wrench,
  Anchor,
  ShieldCheck,
  HardHat,
  Sparkles,
  Dices,
  Check,
  Sliders,
  Layers,
  Palette,
  Briefcase,
  Radio,
  FileCheck,
  Building2,
  Warehouse,
  Glasses,
  CheckCircle2,
} from 'lucide-react';
import {
  AvatarConfig,
  INDUSTRIAL_AVATAR_PRESETS,
  SKIN_TONES,
  HAIR_COLORS,
  HELMET_OPTIONS,
  EYEWEAR_OPTIONS,
  HAIR_STYLE_OPTIONS,
  OUTFIT_OPTIONS,
  TOOL_OPTIONS,
  BACKGROUND_OPTIONS,
  generateIndustrialAvatarSvg,
  svgToDataUrl,
  generateRandomIndustrialAvatar,
} from '../utils/industrialAvatars';
import { useLanguage } from '../i18n/LanguageContext';

interface AvatarCreatorProps {
  currentAvatar?: string;
  onSelectAvatar: (dataUrl: string, config?: AvatarConfig) => void;
  onCancel?: () => void;
  userName?: string;
  userRole?: string;
}

export const AvatarCreator: React.FC<AvatarCreatorProps> = ({
  currentAvatar,
  onSelectAvatar,
  onCancel,
  userName = 'Supervisor / Operador',
  userRole = 'Armazém Central',
}) => {
  const { t } = useLanguage();
  // Modo: 'presets' (Galeria Temática) vs 'custom' (Criador Personalizado)
  const [tab, setTab] = useState<'presets' | 'custom'>('presets');
  const [categoryFilter, setCategoryFilter] = useState<'all' | 'supervisor' | 'mecanica' | 'portuario' | 'operario' | 'referencia'>('all');

  // Configuração atual do avatar no modo custom
  const [customConfig, setCustomConfig] = useState<AvatarConfig>(() => {
    return generateRandomIndustrialAvatar();
  });

  // Configuração selecionada na galeria de presets
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);

  // SVG gerado para o modo custom
  const customSvgString = useMemo(() => {
    return generateIndustrialAvatarSvg(customConfig);
  }, [customConfig]);

  const customDataUrl = useMemo(() => {
    return svgToDataUrl(customSvgString);
  }, [customSvgString]);

  // Lista de presets filtrada por categoria
  const filteredPresets = useMemo(() => {
    if (categoryFilter === 'all') return INDUSTRIAL_AVATAR_PRESETS;
    if (categoryFilter === 'referencia') {
      return INDUSTRIAL_AVATAR_PRESETS.filter((p) => p.id?.startsWith('ref-'));
    }
    return INDUSTRIAL_AVATAR_PRESETS.filter((p) => p.category === categoryFilter);
  }, [categoryFilter]);

  // Sub-abas do customizador interativo
  const [customSubTab, setCustomSubTab] = useState<'background' | 'tools' | 'headwear' | 'outfit' | 'face'>('background');

  // Randomizar avatar custom
  const handleRandomize = () => {
    const random = generateRandomIndustrialAvatar();
    setCustomConfig(random);
  };

  // Aplicar preset selecionado
  const handleApplyPreset = (preset: AvatarConfig) => {
    const svg = generateIndustrialAvatarSvg(preset);
    const dataUrl = svgToDataUrl(svg);
    onSelectAvatar(dataUrl, preset);
  };

  // Aplicar custom
  const handleApplyCustom = () => {
    onSelectAvatar(customDataUrl, customConfig);
  };

  return (
    <div className="space-y-4">
      {/* Header com Tabs e Botão Aleatório */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-gray-100 dark:border-slate-800">
        <div className="flex items-center gap-1.5 p-1 bg-gray-100 dark:bg-slate-800/80 rounded-xl border border-gray-200 dark:border-slate-700 text-xs font-bold">
          <button
            type="button"
            onClick={() => setTab('presets')}
            className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
              tab === 'presets'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>{t('modals.avatarGalleryParen')}{INDUSTRIAL_AVATAR_PRESETS.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setTab('custom')}
            className={`px-3 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1.5 ${
              tab === 'custom'
                ? 'bg-white dark:bg-slate-900 text-blue-600 dark:text-blue-400 shadow-xs'
                : 'text-gray-600 dark:text-slate-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>{t('modals.customCreator')}</span>
          </button>
        </div>

        {tab === 'custom' && (
          <button
            type="button"
            onClick={handleRandomize}
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-900/40 rounded-xl border border-amber-200 dark:border-amber-800 transition cursor-pointer"
            title={t('modals.randomIndustrialCombo')}
          >
            <Dices className="w-4 h-4 text-amber-600" />
            <span>{t('modals.randomize')}</span>
          </button>
        )}
      </div>

      {/* ABA 1: GALERIA DE PRESETS INDUSTRIAIS & CORPORATIVOS */}
      {tab === 'presets' && (
        <div className="space-y-4">
          {/* Filtros de Categoria */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
              }`}
            >
              {t('shell.allParen')}{INDUSTRIAL_AVATAR_PRESETS.length})
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('supervisor')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 ${
                categoryFilter === 'supervisor'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
              }`}
            >
              <FileCheck className="w-3.5 h-3.5 text-emerald-500" />
              <span>{t('modals.supervisorsOffice')}</span>
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('mecanica')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 ${
                categoryFilter === 'mecanica'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 text-blue-500" />
              <span>{t('modals.mechanicsWorkshop')}</span>
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('portuario')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 ${
                categoryFilter === 'portuario'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
              }`}
            >
              <Anchor className="w-3.5 h-3.5 text-cyan-500" />
              <span>{t('modals.portQuay')}</span>
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('operario')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 ${
                categoryFilter === 'operario'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
              }`}
            >
              <HardHat className="w-3.5 h-3.5 text-amber-500" />
              <span>{t('modals.operatorsMachinery')}</span>
            </button>
            <button
              type="button"
              onClick={() => setCategoryFilter('referencia')}
              className={`px-3 py-1.5 rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 ${
                categoryFilter === 'referencia'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-slate-300 hover:bg-gray-200'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 text-amber-500" />
              <span>{t('modals.refPhotoStyle')}</span>
            </button>
          </div>

          {/* Grid de Presets em Estilo Circular da Foto */}
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3.5 max-h-[58vh] overflow-y-auto p-1">
            {filteredPresets.map((preset) => {
              const svg = generateIndustrialAvatarSvg(preset);
              const dataUrl = svgToDataUrl(svg);
              const isSelected = selectedPresetId === preset.id;

              return (
                <div
                  key={preset.id}
                  onClick={() => setSelectedPresetId(preset.id || null)}
                  className={`p-3 rounded-2xl border transition-all cursor-pointer flex flex-col items-center text-center group relative overflow-hidden ${
                    isSelected
                      ? 'bg-blue-50/80 dark:bg-blue-950/40 border-blue-500 shadow-md ring-2 ring-blue-500/20'
                      : 'bg-white dark:bg-slate-800/60 border-gray-200 dark:border-slate-700/80 hover:border-blue-300 hover:shadow-xs'
                  }`}
                >
                  {/* Badge de Destaque */}
                  <div className="w-full flex items-center justify-between text-[9px] font-black uppercase text-gray-500 dark:text-slate-400">
                    <span className="px-1.5 py-0.2 rounded-md bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-slate-300">
                      {preset.category === 'supervisor'
                        ? t('modals.supervisorEmoji')
                        : preset.category === 'mecanica'
                        ? t('modals.mechanicsEmoji')
                        : preset.category === 'portuario'
                        ? t('modals.portWorker')
                        : t('modals.operatorEmoji')}
                    </span>
                    {preset.tool === 'clipboard' && (
                      <span className="text-emerald-600 dark:text-emerald-400 font-bold">{t('modals.clipboardCheck')}</span>
                    )}
                  </div>

                  {/* Círculo do Avatar exatamente como na imagem de referência */}
                  <div className="w-22 h-22 rounded-full overflow-hidden shadow-sm border-2 border-white dark:border-slate-700 mt-2 group-hover:scale-105 transition-transform bg-[#B8D3E6]">
                    <img src={dataUrl} alt={preset.name} className="w-full h-full object-cover" />
                  </div>

                  <h5 className="text-[11.5px] font-bold text-gray-900 dark:text-white mt-2 leading-tight">
                    {preset.name}
                  </h5>
                  <p className="text-[9.5px] text-gray-500 dark:text-slate-400 line-clamp-1 mt-0.5">
                    {preset.role}
                  </p>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleApplyPreset(preset);
                    }}
                    className={`mt-2.5 w-full py-1.5 text-[11px] font-bold rounded-xl transition flex items-center justify-center gap-1 cursor-pointer ${
                      isSelected
                        ? 'bg-blue-600 text-white hover:bg-blue-700 shadow-xs'
                        : 'bg-gray-100 dark:bg-slate-700 text-gray-700 dark:text-slate-200 hover:bg-blue-600 hover:text-white'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('modals.useThisAvatar')}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* ABA 2: CRIADOR PERSONALIZADO INTERATIVO */}
      {tab === 'custom' && (
        <div className="grid grid-cols-1 md:grid-cols-12 gap-5 items-start">
          {/* Coluna Esquerda: Live Preview do Avatar Circular */}
          <div className="md:col-span-4 flex flex-col items-center p-4 bg-gray-50 dark:bg-slate-800/40 rounded-2xl border border-gray-200 dark:border-slate-700/80 text-center space-y-3">
            <div className="relative group">
              <div className="w-36 h-36 rounded-full overflow-hidden shadow-xl border-4 border-white dark:border-slate-700 bg-[#B8D3E6] flex items-center justify-center ring-4 ring-blue-500/20">
                <img src={customDataUrl} alt="Preview Avatar" className="w-full h-full object-cover" />
              </div>
              <button
                type="button"
                onClick={handleRandomize}
                className="absolute bottom-0 right-0 p-2 bg-amber-500 hover:bg-amber-600 text-white rounded-full shadow-md cursor-pointer transition flex items-center justify-center border-2 border-white dark:border-slate-800"
                title={t('modals.randomizeAvatar')}
              >
                <Dices className="w-4 h-4" />
              </button>
            </div>

            <div>
              <h4 className="text-xs font-bold text-gray-900 dark:text-white">{userName}</h4>
              <p className="text-[10.5px] text-gray-500 dark:text-slate-400 font-mono mt-0.5">{userRole}</p>
              <div className="mt-1 flex flex-wrap items-center justify-center gap-1">
                <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-900">
                  {customConfig.tool === 'clipboard' ? t('modals.withClipboard') : t('modals.portrait')}
                </span>
                {customConfig.helmet !== 'none' && (
                  <span className="text-[9px] font-black uppercase px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900">
                    {t('modals.helmetEmoji')}</span>
                )}
              </div>
            </div>

            {/* Alternar Graxa de Oficina no Rosto */}
            <label className="flex items-center gap-2 p-2 rounded-xl bg-white dark:bg-slate-800 border border-gray-200 dark:border-slate-700 w-full text-left text-xs font-semibold text-gray-700 dark:text-slate-300 cursor-pointer hover:bg-gray-50 transition">
              <input
                type="checkbox"
                checked={customConfig.greaseSmudge || false}
                onChange={(e) => setCustomConfig((prev) => ({ ...prev, greaseSmudge: e.target.checked }))}
                className="w-4 h-4 text-blue-600 rounded border-gray-300 cursor-pointer"
              />
              <span className="flex items-center gap-1.5">
                <span>🛢️</span>
                <span>{t('modals.workshopGreaseFace')}</span>
              </span>
            </label>

            <button
              type="button"
              onClick={handleApplyCustom}
              className="w-full py-2.5 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-xl shadow-md transition flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Check className="w-4 h-4" />
              <span>{t('modals.applyToMyProfile')}</span>
            </button>
          </div>

          {/* Coluna Direita: Controles de Customização por Camadas */}
          <div className="md:col-span-8 space-y-3.5">
            {/* Sub-Tabs de Customização */}
            <div className="flex flex-wrap items-center gap-1 p-1 bg-gray-100 dark:bg-slate-800 rounded-xl border border-gray-200 dark:border-slate-700 text-[11px] font-bold">
              <button
                type="button"
                onClick={() => setCustomSubTab('background')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  customSubTab === 'background' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs' : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                <span>🏢</span>
                <span>{t('modals.backgroundScene')}</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomSubTab('tools')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  customSubTab === 'tools' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs' : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                <span>📋</span>
                <span>{t('modals.clipboardAndTools')}</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomSubTab('headwear')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  customSubTab === 'headwear' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs' : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                <span>⛑️</span>
                <span>{t('modals.helmetsAndCaps')}</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomSubTab('outfit')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  customSubTab === 'outfit' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs' : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                <span>🦺</span>
                <span>{t('modals.clothingUniform')}</span>
              </button>
              <button
                type="button"
                onClick={() => setCustomSubTab('face')}
                className={`px-2.5 py-1.5 rounded-lg transition cursor-pointer flex items-center gap-1 ${
                  customSubTab === 'face' ? 'bg-white dark:bg-slate-900 text-blue-600 shadow-2xs' : 'text-gray-600 dark:text-slate-400'
                }`}
              >
                <span>👓</span>
                <span>{t('modals.faceAndGlasses')}</span>
              </button>
            </div>

            {/* Sub-Tab 1: Cenário & Fundo (Escritório, Armazém, Oficina, Porto e Foto Pastel) */}
            {customSubTab === 'background' && (
              <div className="space-y-2.5 p-3.5 bg-white dark:bg-slate-800/40 rounded-xl border border-gray-200 dark:border-slate-700/80">
                <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300">
                  {t('modals.backgroundSceneLong')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {BACKGROUND_OPTIONS.map((bg) => (
                    <button
                      key={bg.id}
                      type="button"
                      onClick={() => setCustomConfig((prev) => ({ ...prev, background: bg.id }))}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                        customConfig.background === bg.id
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 ring-1 ring-blue-500'
                          : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 hover:bg-gray-100'
                      }`}
                    >
                      <div className={`w-7 h-7 rounded-full shrink-0 ${bg.preview} shadow-2xs border border-gray-300 dark:border-slate-600 flex items-center justify-center font-bold text-xs`}>
                        {bg.id === 'office' ? '🏢' : bg.id === 'warehouse' ? '📦' : bg.id === 'workshop' ? '🔧' : bg.id === 'port' ? '⚓' : '🎨'}
                      </div>
                      <div>
                        <div className="text-[11px] font-bold text-gray-900 dark:text-white leading-tight">
                          {bg.name}
                        </div>
                        <div className="text-[9.5px] text-gray-500 dark:text-slate-400 mt-0.5">
                          {bg.desc}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Sub-Tab 2: Prancheta & Ferramentas */}
            {customSubTab === 'tools' && (
              <div className="space-y-2.5 p-3.5 bg-white dark:bg-slate-800/40 rounded-xl border border-gray-200 dark:border-slate-700/80">
                <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300">
                  {t('modals.supervisorClipboardLong')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {TOOL_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCustomConfig((prev) => ({ ...prev, tool: opt.id }))}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                        customConfig.tool === opt.id
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 ring-1 ring-blue-500'
                          : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 hover:bg-gray-100'
                      }`}
                    >
                      <span className="text-2xl shrink-0">{opt.icon}</span>
                      <div>
                        <div className="text-[11px] font-bold text-gray-900 dark:text-white leading-tight">
                          {opt.name}
                        </div>
                        <div className="text-[9.5px] text-gray-500 dark:text-slate-400 mt-0.5">
                          {opt.desc}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Sub-Tab 3: Capacetes & Bonés */}
            {customSubTab === 'headwear' && (
              <div className="space-y-3 p-3.5 bg-white dark:bg-slate-800/40 rounded-xl border border-gray-200 dark:border-slate-700/80">
                <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                  {t('modals.ppeHelmetOrCap')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {HELMET_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCustomConfig((prev) => ({ ...prev, helmet: opt.id }))}
                      className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex items-center gap-2 ${
                        customConfig.helmet === opt.id
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 font-bold text-blue-900 dark:text-blue-200'
                          : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300 hover:bg-gray-100'
                      }`}
                    >
                      <span className="text-lg">{opt.icon}</span>
                      <span className="text-[10.5px] leading-tight">{opt.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Sub-Tab 4: Vestuário / Farda */}
            {customSubTab === 'outfit' && (
              <div className="space-y-2.5 p-3.5 bg-white dark:bg-slate-800/40 rounded-xl border border-gray-200 dark:border-slate-700/80">
                <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300">
                  {t('modals.clothingDesc')}</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {OUTFIT_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCustomConfig((prev) => ({ ...prev, outfit: opt.id }))}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer flex items-center gap-2.5 ${
                        customConfig.outfit === opt.id
                          ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 ring-1 ring-blue-500'
                          : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 hover:bg-gray-100'
                      }`}
                    >
                      <div
                        className="w-6 h-6 rounded-lg shrink-0 border border-white/20 shadow-2xs"
                        style={{ backgroundColor: opt.color }}
                      />
                      <div>
                        <div className="text-[11px] font-bold text-gray-900 dark:text-white leading-tight">
                          {opt.name}
                        </div>
                        <div className="text-[9.5px] text-gray-500 dark:text-slate-400 mt-0.5">
                          {opt.desc}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Sub-Tab 5: Rosto, Óculos, Cabelo & Tom de Pele */}
            {customSubTab === 'face' && (
              <div className="space-y-3.5 p-3.5 bg-white dark:bg-slate-800/40 rounded-xl border border-gray-200 dark:border-slate-700/80">
                {/* Óculos da Foto de Referência */}
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1.5 flex items-center gap-1.5">
                    <Glasses className="w-3.5 h-3.5 text-blue-500" />
                    <span>{t('modals.glassesRefStyle')}</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {EYEWEAR_OPTIONS.map((ew) => (
                      <button
                        key={ew.id}
                        type="button"
                        onClick={() => setCustomConfig((prev) => ({ ...prev, eyewear: ew.id }))}
                        className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex items-center gap-2 ${
                          customConfig.eyewear === ew.id
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 font-bold text-blue-900 dark:text-blue-200'
                            : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300 hover:bg-gray-100'
                        }`}
                      >
                        <span>{ew.icon}</span>
                        <span className="text-[10px] leading-tight">{ew.name}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Tom de Pele */}
                <div className="pt-2 border-t border-gray-100 dark:border-slate-700">
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                    {t('modals.skinTone')}</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {SKIN_TONES.map((st) => (
                      <button
                        key={st.id}
                        type="button"
                        onClick={() => setCustomConfig((prev) => ({ ...prev, skinTone: st.id }))}
                        className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                          customConfig.skinTone === st.id ? 'scale-115 border-blue-600 ring-2 ring-blue-400/40' : 'border-white dark:border-slate-700 hover:scale-105'
                        }`}
                        style={{ backgroundColor: st.id }}
                        title={st.name}
                      />
                    ))}
                  </div>
                </div>

                {/* Corte / Penteado de Cabelo (quando não usar capacete) */}
                <div className="pt-2 border-t border-gray-100 dark:border-slate-700">
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                    {t('modals.hairStylePhoto')}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {HAIR_STYLE_OPTIONS.map((hs) => (
                      <button
                        key={hs.id}
                        type="button"
                        onClick={() => setCustomConfig((prev) => ({ ...prev, hairStyle: hs.id }))}
                        className={`p-2 rounded-xl border text-left text-xs transition cursor-pointer flex items-center gap-1.5 ${
                          customConfig.hairStyle === hs.id
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 font-bold text-blue-900 dark:text-blue-200'
                            : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300 hover:bg-gray-100'
                        }`}
                      >
                        <span>{hs.icon}</span>
                        <span className="text-[10px] leading-tight truncate">{hs.name.split('(')[0]}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Cor do Cabelo */}
                <div className="pt-2 border-t border-gray-100 dark:border-slate-700">
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                    {t('modals.hairBeardColor')}</label>
                  <div className="flex flex-wrap items-center gap-2">
                    {HAIR_COLORS.map((hc) => (
                      <button
                        key={hc.id}
                        type="button"
                        onClick={() => setCustomConfig((prev) => ({ ...prev, hairColor: hc.id }))}
                        className={`w-7 h-7 rounded-full border-2 transition-transform cursor-pointer ${
                          customConfig.hairColor === hc.id ? 'scale-115 border-blue-600 ring-2 ring-blue-400/40' : 'border-white dark:border-slate-700 hover:scale-105'
                        }`}
                        style={{ backgroundColor: hc.id }}
                        title={hc.name}
                      />
                    ))}
                  </div>
                </div>

                {/* Barba & Pêlos Faciais */}
                <div className="pt-2 border-t border-gray-100 dark:border-slate-700">
                  <label className="block text-[11px] font-bold text-gray-700 dark:text-slate-300 mb-1.5">
                    {t('modals.beardFacialHair')}</label>
                  <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                    {[
                      { id: 'none', label: t('modals.noBeard') },
                      { id: 'stubble', label: t('modals.toDo') },
                      { id: 'beard', label: t('modals.fullBeard') },
                      { id: 'mustache', label: t('modals.mustache') },
                      { id: 'goatee', label: t('modals.goatee') },
                    ].map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => setCustomConfig((prev) => ({ ...prev, facialHair: b.id }))}
                        className={`p-1.5 rounded-lg border text-center transition cursor-pointer font-semibold ${
                          customConfig.facialHair === b.id
                            ? 'bg-blue-50 dark:bg-blue-950/40 border-blue-500 text-blue-900 dark:text-blue-300 font-bold'
                            : 'bg-gray-50/70 dark:bg-slate-900/40 border-gray-200 dark:border-slate-700 text-gray-700 dark:text-slate-300'
                        }`}
                      >
                        {b.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
