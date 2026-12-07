import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ChevronDown,
  MapPin,
  Package,
  Search,
  Truck,
  X,
} from 'lucide-react';
import { EquipamentoRecord, SaidaRecord, StockItem, UserRole } from '../types';
import {
  cleanScannerInput,
  EquipamentoSearchIndex,
  EquipamentoSearchResultItem,
  findLastSaidaForEquipment,
  getWarehouseDisplayLabel,
  MatchTier,
  searchEquipamentosSmart,
  searchStocksSmart,
  splitHighlightSegments,
  StockSearchIndex,
  StockSearchResultItem,
} from '../utils/smartSearch';
import { getTotalEur, parseEuNumber } from '../utils/stockValues';
import { determineRecordWarehouse } from '../utils/warehouseUtils';
import { getEquipmentSituationWarning } from '../utils/equipmentImport';
import { parseNumericQty } from '../utils/stockUtils';
import { useLanguage } from '../i18n/LanguageContext';

/* ============================================================================
 * UTILITÁRIO VISUAL: HIGHLIGHT DE TEXTO
 * ============================================================================ */

export const HighlightText: React.FC<{
  text: string;
  query: string;
  className?: string;
}> = ({ text, query, className = '' }) => {
  const segments = useMemo(() => splitHighlightSegments(text || '', query || ''), [text, query]);
  if (!text) return null;
  if (segments.length === 0) return <span className={className}>{text}</span>;

  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.match ? (
          <mark
            key={idx}
            className="bg-amber-200/90 dark:bg-amber-500/35 text-slate-950 dark:text-amber-100 rounded-xs px-0.5 font-bold"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
};

/* ============================================================================
 * CARTÃO DE CONFIRMAÇÃO DE ARTIGO EXATO
 * ============================================================================ */

export const ExactStockCard: React.FC<{
  item: StockItem;
  stockIndex?: StockSearchIndex;
  userRole?: UserRole | string;
  className?: string;
  onUnlink?: () => void;
  unlinkLabel?: string;
}> = ({ item, stockIndex, userRole, className = '', onUnlink, unlinkLabel }) => {
  const { t } = useLanguage();
  const pn = String(item['N.S / PART NUMBER'] || item['PART NUMBER'] || '').trim() || '--';
  const desc = String(item['DESCRIPTION / SHORT TEXT'] || item['DESCRIPTION'] || '').trim() || '--';
  const brand = String(item['BRAND'] || '').trim() || '--';
  const category = String(item['CATEGORIA'] || '').trim() || '--';
  const location = String(item['LOCATION'] || '').trim() || '--';
  const uom = String(item['UN. M'] || item['UN'] || 'UN').trim();
  const stockQty = parseNumericQty(item['STOCK'] ?? (item as any).QUANTIDADE);
  const wh = determineRecordWarehouse(item, 'PEMBA');
  const whLabel = getWarehouseDisplayLabel(wh);

  const otherWarehouses = useMemo(() => {
    if (!stockIndex) return [];
    const pnNorm = String(pn || '')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '');
    if (!pnNorm) return [];
    const whMap = stockIndex.pnWarehouses.get(pnNorm);
    if (!whMap) return [];
    const out: Array<{ label: string; qty: number }> = [];
    (['PEMBA', 'AFUNGI', 'MAPUTO'] as const).forEach((w) => {
      if (w === wh) return;
      const q = whMap.get(w) || 0;
      if (q > 0) {
        out.push({ label: getWarehouseDisplayLabel(w), qty: q });
      }
    });
    return out;
  }, [stockIndex, pn, wh]);

  const canViewEur = userRole === 'ADMIN' || userRole === 'MANAGER';
  const unitEur = parseEuNumber(item['UNIT PRICE EUR']);
  const totalEur = getTotalEur(item);

  return (
    <div
      className={`rounded-xl border border-emerald-300 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/25 px-3 py-2.5 text-[11px] space-y-1.5 ${className}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200 font-bold min-w-0">
          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
          <span className="text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-400 shrink-0">
            {t('ops.exactMatch')}</span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="font-mono font-black text-slate-900 dark:text-white truncate">{pn}</span>
        </div>

        <div className="flex items-center gap-2 text-[10.5px] tabular-nums font-mono font-bold text-slate-700 dark:text-slate-300">
          <span className={stockQty > 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-400'}>
            {t('b4a.stockColon')} {stockQty} {uom}
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span className="font-sans text-slate-700 dark:text-slate-300">{t('ops.warehouse')} {whLabel}</span>
          {onUnlink && (
            <button
              type="button"
              onClick={onUnlink}
              className="ml-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white/80 dark:bg-slate-800 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/70 font-sans text-[10px] font-bold transition cursor-pointer"
              title={unlinkLabel || t('common.clear')}
            >
              <X className="w-3 h-3" />
              <span>{unlinkLabel || t('common.clear')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="text-xs font-semibold text-slate-900 dark:text-white leading-snug truncate" title={desc}>
        {desc}
      </div>

      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-600 dark:text-slate-300">
        <span>{t('ops.brandColon')} <strong className="text-slate-800 dark:text-slate-100">{brand}</strong></span>
        <span aria-hidden="true">·</span>
        <span>{t('ops.categoryColon')} <strong className="text-slate-800 dark:text-slate-100">{category}</strong></span>
        <span aria-hidden="true">·</span>
        <span>{t('ops.locationColon')} <strong className="text-slate-800 dark:text-slate-100 font-mono">{location}</strong></span>
        {otherWarehouses.length > 0 && (
          <>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-indigo-700 dark:text-indigo-300">
              {otherWarehouses.map((ow) => `também existe no ${ow.label}: ${ow.qty} ${uom.toLowerCase()}`).join(' · ')}
            </span>
          </>
        )}
      </div>

      {canViewEur && (
        <div className="flex flex-wrap items-center gap-3 pt-1 border-t border-emerald-200/70 dark:border-emerald-800/50 text-[10.5px] font-mono tabular-nums text-slate-700 dark:text-slate-300">
          <span>
            {t('modals.unitPriceEurColon')}{' '}
            <strong className="text-slate-900 dark:text-white">
              {unitEur > 0 ? `${unitEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : '--'}
            </strong>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {t('modals.totalValueEurColon')}{' '}
            <strong className="text-slate-900 dark:text-white">
              {totalEur > 0 ? `${totalEur.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €` : '0,00 €'}
            </strong>
          </span>
        </div>
      )}
    </div>
  );
};

/* ============================================================================
 * CARTÃO DE CONFIRMAÇÃO DE EQUIPAMENTO EXATO
 * ============================================================================ */

export const ExactEquipmentCard: React.FC<{
  equipamento: EquipamentoRecord;
  saidas?: SaidaRecord[];
  className?: string;
}> = ({ equipamento, saidas = [], className = '' }) => {
  const { t } = useLanguage();
  const fleet = String(equipamento['Fleet Nº'] || '').trim() || '--';
  const asset = String(equipamento['Asset Nº'] || '').trim() || '--';
  const plate = String(equipamento['Plate-Nº'] || '').trim() || '--';
  const serial = String(equipamento['Serial-Nº'] || '').trim() || '--';
  const eqType = String(equipamento['TYPE EQUIPMENT'] || equipamento['Type Discription'] || 'Equipamento').trim();
  const brandModel = [equipamento['Brand'], equipamento['Model']].filter(Boolean).join(' ') || '--';
  const project = String(equipamento['PROJECT'] || equipamento['Current Location'] || '--').trim();
  const situation = String(equipamento['ACTUAL SITUATION'] || equipamento.Condition || '--').trim();
  const locationCc = String(equipamento['LOCATION'] || '').trim() || '--';
  const company = String(equipamento['COMPANY'] || '').trim();

  const warningMsg = useMemo(() => getEquipmentSituationWarning(equipamento), [equipamento]);
  const lastExit = useMemo(
    () => findLastSaidaForEquipment(saidas, equipamento),
    [saidas, equipamento]
  );

  return (
    <div className={`space-y-1.5 ${className}`}>
      {warningMsg && (
        <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700/70 text-amber-900 dark:text-amber-200 text-[11px] flex items-center gap-2 font-semibold">
          <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
          <span>{warningMsg}</span>
        </div>
      )}

      <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-300 dark:border-emerald-800/70 space-y-1.5 text-[11px]">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 font-bold text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-[10px] uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
              {t('ops.exactMatch')}</span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="font-mono font-black text-slate-900 dark:text-white">{fleet}</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-slate-700 dark:text-slate-300">
            <span>{eqType}</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-slate-900 dark:text-white">{project}</span>
            <span aria-hidden="true">·</span>
            <span
              className={`font-bold ${
                warningMsg ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {situation}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10.5px] text-slate-700 dark:text-slate-300">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block text-[9.5px]">{t('modals.assetPlateColon')}</span>
            <strong className="font-mono font-semibold text-slate-900 dark:text-white">
              {asset} / {plate}
            </strong>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block text-[9.5px]">{t('modals.brandAndModelColon')}</span>
            <strong className="font-semibold text-slate-900 dark:text-white">{brandModel}</strong>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block text-[9.5px]">{t('modals.serialNoColon')}</span>
            <strong className="font-mono font-semibold text-slate-900 dark:text-white">{serial}</strong>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block text-[9.5px]">Location (C.C){company ? t('modals.dotCompany') : ''}:</span>
            <strong className="font-semibold text-slate-900 dark:text-white">
              {locationCc}{company ? ` · ${company}` : ''}
            </strong>
          </div>
        </div>

        <div className="pt-1 border-t border-emerald-200/70 dark:border-emerald-800/50 flex items-center justify-between flex-wrap gap-2 text-[10px] text-slate-600 dark:text-slate-300">
          <span>
            <strong className="text-orange-700 dark:text-orange-400">{t('modals.lastRecordedExitColon')}</strong>{' '}
            <span className="font-mono font-semibold text-slate-900 dark:text-white">{lastExit.summaryText}</span>
          </span>
          {lastExit.matchCount > 0 && (
            <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {lastExit.matchCount} {lastExit.matchCount === 1 ? 'movimento' : 'movimentos'}
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

/* ============================================================================
 * COMPONENTE GENÉRICO ACESSÍVEL: SmartPicker
 * ============================================================================ */

export interface SmartPickerOption<T> {
  id: string;
  item: T;
  tier: MatchTier;
  primaryText: string;
  secondaryText?: string;
  metaRight?: string;
  metaSubline?: string;
  isWarning?: boolean;
}

interface SmartPickerProps<T> {
  value: string;
  onChange: (value: string) => void;
  onSelect: (item: T, meta: { reason: 'click' | 'enter' | 'paste' | 'scanner' }) => void;
  /** Chamado automaticamente quando há 1 correspondência exata única ao digitar */
  onAutoExactMatch?: (item: T) => void;
  /** Chamado quando deixa de existir correspondência exata única durante a escrita */
  onClearExactMatch?: () => void;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  disabled?: boolean;
  required?: boolean;
  showSearchIcon?: boolean;
  /** Resultado já computado externamente a partir do smartSearch */
  query?: string;
  options: SmartPickerOption<T>[];
  exactCount: number;
  hasMultipleExact: boolean;
  showNoExactWarning: boolean;
  autoSelectItem: T | null;
  totalResults: number;
  pageSize?: number;
  ariaLabel?: string;
  emptyText?: string;
  /** Quando true, mantém o dropdown aberto mesmo com 1 exato ao focar */
  keepOpenOnSingleExact?: boolean;
  /** Quando true, nunca auto-seleciona ao digitar/scanner/Enter sem escolha explícita do utilizador */
  disableAutoSelect?: boolean;
}

const TIER_LABEL: Record<MatchTier, string> = {
  EXATO: 'Exato',
  COMECA_POR: 'Começa por',
  CONTEM: 'Contém',
  PARECIDO: 'Parecido',
};

export function SmartPicker<T>({
  value,
  onChange,
  onSelect,
  onAutoExactMatch,
  onClearExactMatch,
  placeholder = 'Pesquisar...',
  className = '',
  inputClassName = '',
  disabled = false,
  required = false,
  showSearchIcon = false,
  options,
  exactCount,
  hasMultipleExact,
  showNoExactWarning,
  autoSelectItem,
  totalResults,
  pageSize = 50,
  ariaLabel,
  emptyText = 'Sem correspondências na base. Pode continuar com texto livre.',
  keepOpenOnSingleExact = false,
  disableAutoSelect = false,
}: SmartPickerProps<T>) {
  const { t } = useLanguage();
  const listboxId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lastAutoMatchedRef = useRef<T | null>(null);

  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState<number>(-1);
  const [visibleCount, setVisibleCount] = useState<number>(pageSize);
  const [dropdownRect, setDropdownRect] = useState<{
    top: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);
  const explicitSelectionRef = useRef(false);

  const visibleOptions = useMemo(
    () => options.slice(0, visibleCount),
    [options, visibleCount]
  );

  // Reinicia paginação e índice ativo ao mudar texto ou opções
  useEffect(() => {
    setVisibleCount(pageSize);
    setActiveIndex(!disableAutoSelect && options.length > 0 ? 0 : -1);
  }, [value, pageSize, options.length, disableAutoSelect]);

  // Preenche automaticamente apenas quando houver 1 correspondência exata única ao digitar
  useEffect(() => {
    const trimmed = cleanScannerInput(value);
    if (!trimmed) {
      explicitSelectionRef.current = false;
      if (lastAutoMatchedRef.current !== null) {
        lastAutoMatchedRef.current = null;
        onClearExactMatch?.();
      }
      return;
    }

    if (explicitSelectionRef.current) {
      return;
    }

    if (exactCount === 1 && autoSelectItem) {
      if (lastAutoMatchedRef.current !== autoSelectItem) {
        lastAutoMatchedRef.current = autoSelectItem;
        onAutoExactMatch?.(autoSelectItem);
      }
    } else if (lastAutoMatchedRef.current !== null) {
      lastAutoMatchedRef.current = null;
      onClearExactMatch?.();
    }
  }, [value, exactCount, autoSelectItem, onAutoExactMatch, onClearExactMatch]);

  // Posiciona o dropdown via Portal (nunca corta dentro de tabelas com overflow!)
  const updateDropdownPosition = () => {
    const el = inputRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const viewportH = window.innerHeight || 800;
    const viewportW = window.innerWidth || 1200;
    const spaceBelow = viewportH - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const desiredWidth = Math.min(Math.max(rect.width, 320), viewportW - 24);
    const left = Math.max(12, Math.min(rect.left, viewportW - desiredWidth - 12));

    if (spaceBelow >= 210 || spaceBelow >= spaceAbove) {
      setDropdownRect({
        top: rect.bottom + 4,
        left,
        width: desiredWidth,
        maxHeight: Math.max(180, Math.min(340, spaceBelow)),
      });
    } else {
      const mh = Math.max(180, Math.min(340, spaceAbove));
      setDropdownRect({
        top: Math.max(8, rect.top - mh - 4),
        left,
        width: desiredWidth,
        maxHeight: mh,
      });
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    updateDropdownPosition();
    const handleReposition = () => updateDropdownPosition();
    window.addEventListener('scroll', handleReposition, true);
    window.addEventListener('resize', handleReposition);
    return () => {
      window.removeEventListener('scroll', handleReposition, true);
      window.removeEventListener('resize', handleReposition);
    };
  }, [isOpen, visibleOptions.length, value]);

  // Fecha ao clicar fora
  useEffect(() => {
    if (!isOpen) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (containerRef.current?.contains(target)) return;
      if (listRef.current?.contains(target)) return;
      setIsOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [isOpen]);

  // Mantém item ativo visível durante navegação por setas
  useEffect(() => {
    if (!isOpen || activeIndex < 0 || !listRef.current) return;
    const optEl = listRef.current.querySelector(`[data-option-index="${activeIndex}"]`) as HTMLElement | null;
    if (optEl) {
      optEl.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIndex, isOpen]);

  const handleChooseOption = (
    opt: SmartPickerOption<T>,
    reason: 'click' | 'enter' | 'paste' | 'scanner'
  ) => {
    explicitSelectionRef.current = true;
    lastAutoMatchedRef.current = opt.item;
    onSelect(opt.item, { reason });
    setIsOpen(false);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    explicitSelectionRef.current = false;
    const raw = e.target.value;
    // Leitor de código de barras pode incluir \r ou \n no evento change
    const hadNewline = /[\r\n]/.test(raw);
    const cleaned = hadNewline ? cleanScannerInput(raw) : raw;
    onChange(cleaned);
    if (!isOpen) setIsOpen(true);

    if (!disableAutoSelect && hadNewline && exactCount === 1 && autoSelectItem) {
      explicitSelectionRef.current = true;
      lastAutoMatchedRef.current = autoSelectItem;
      onSelect(autoSelectItem, { reason: 'scanner' });
      setIsOpen(false);
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    explicitSelectionRef.current = false;
    const pastedRaw = e.clipboardData?.getData('text') || '';
    if (!pastedRaw) return;
    const cleaned = cleanScannerInput(pastedRaw);
    if (cleaned !== pastedRaw) {
      e.preventDefault();
      onChange(cleaned);
      setIsOpen(true);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(0);
      } else {
        setActiveIndex((prev) =>
          visibleOptions.length === 0 ? -1 : Math.min(visibleOptions.length - 1, prev + 1)
        );
      }
      return;
    }

    if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (!isOpen) {
        setIsOpen(true);
        setActiveIndex(Math.max(0, visibleOptions.length - 1));
      } else {
        setActiveIndex((prev) => Math.max(0, prev - 1));
      }
      return;
    }

    if (e.key === 'Escape') {
      if (isOpen) {
        e.preventDefault();
        setIsOpen(false);
      }
      return;
    }

    if (e.key === 'Enter') {
      // Leitor de código de barras envia Enter no fim da leitura: nunca submete o formulário inteiro aqui
      if (!disableAutoSelect && exactCount === 1 && autoSelectItem && !hasMultipleExact) {
        e.preventDefault();
        const trimmed = cleanScannerInput(value);
        if (trimmed !== value) onChange(trimmed);
        lastAutoMatchedRef.current = autoSelectItem;
        onSelect(autoSelectItem, { reason: 'enter' });
        setIsOpen(false);
        return;
      }

      if (isOpen && activeIndex >= 0 && visibleOptions[activeIndex]) {
        e.preventDefault();
        handleChooseOption(visibleOptions[activeIndex], 'enter');
        return;
      }

      if (disableAutoSelect) {
        if (isOpen) {
          e.preventDefault();
          setIsOpen(false);
        }
        return;
      }

      if (hasMultipleExact || showNoExactWarning) {
        e.preventDefault();
        setIsOpen(true);
      }
    }
  };

  const showDropdown =
    isOpen &&
    !disabled &&
    dropdownRect !== null &&
    (cleanScannerInput(value).length > 0 || options.length > 0) &&
    (keepOpenOnSingleExact || exactCount !== 1 || hasMultipleExact || options.length > 1 || showNoExactWarning);

  const activeOptionId =
    showDropdown && activeIndex >= 0 && visibleOptions[activeIndex]
      ? `${listboxId}-opt-${activeIndex}`
      : undefined;

  return (
    <div ref={containerRef} className={`relative ${className}`}>
      <div className="relative flex items-center">
        {showSearchIcon && (
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        )}
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-activedescendant={activeOptionId}
          aria-autocomplete="list"
          aria-label={ariaLabel || placeholder}
          value={value}
          disabled={disabled}
          required={required}
          placeholder={placeholder}
          onFocus={() => setIsOpen(true)}
          onChange={handleInputChange}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          autoComplete="off"
          className={
            inputClassName ||
            `w-full ${showSearchIcon ? 'pl-8' : 'px-2.5'} pr-7 py-1.5 text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:ring-2 focus:ring-blue-500 text-slate-900 dark:text-white`
          }
        />

        <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-0.5">
          {value && !disabled && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                explicitSelectionRef.current = false;
                lastAutoMatchedRef.current = null;
                onChange('');
                onClearExactMatch?.();
                inputRef.current?.focus();
              }}
              className="p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer rounded"
              title={t('common.clear')}
            >
              <X className="w-3 h-3" />
            </button>
          )}
          {!value && (
            <button
              type="button"
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setIsOpen((o) => !o);
                inputRef.current?.focus();
              }}
              className="p-0.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
              title={t('modals.showOptions')}
            >
              <ChevronDown className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {showDropdown &&
        dropdownRect &&
        createPortal(
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            style={{
              position: 'fixed',
              top: `${dropdownRect.top}px`,
              left: `${dropdownRect.left}px`,
              width: `${dropdownRect.width}px`,
              maxHeight: `${dropdownRect.maxHeight}px`,
              zIndex: 9999,
            }}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-slate-900 dark:text-slate-100"
          >
            {/* Cabeçalho de estado da pesquisa */}
            {hasMultipleExact ? (
              <div className="sticky top-0 z-10 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/90 border-b border-amber-200 dark:border-amber-800 text-[10.5px] font-semibold text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2">
                <span>
                  {t('modals.multipleExactMatchesParen')}{exactCount}) — escolha o registo pretendido
                </span>
                <span className="font-mono text-[9.5px] uppercase text-amber-700 dark:text-amber-300 shrink-0">
                  {t('modals.disambiguate')}</span>
              </div>
            ) : exactCount === 1 ? (
              <div className="sticky top-0 z-10 px-3 py-1.5 bg-emerald-50 dark:bg-emerald-950/90 border-b border-emerald-200 dark:border-emerald-800 text-[10.5px] font-semibold text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>{t('ops.exactMatch')}</span>
                </span>
                <span className="font-mono text-[9.5px] text-emerald-700 dark:text-emerald-300">
                  {t('modals.enterClickConfirm')}</span>
              </div>
            ) : showNoExactWarning ? (
              <div className="sticky top-0 z-10 px-3 py-1.5 bg-slate-100 dark:bg-slate-800/95 border-b border-slate-200 dark:border-slate-700 text-[10.5px] font-semibold text-slate-700 dark:text-slate-200">
                {options.length > 0 ? (
                  <span>
                    {t('ops.noExactMatchFor')} <strong className="font-mono">"{cleanScannerInput(value)}"</strong>{t('ops.similarItemsDot')}</span>
                ) : (
                  <span>
                    {t('ops.noExactMatchFor')} <strong className="font-mono">"{cleanScannerInput(value)}"</strong>.
                  </span>
                )}
              </div>
            ) : null}

            {/* Lista de Opções */}
            {visibleOptions.length === 0 ? (
              <div className="px-3 py-3 text-[11px] text-slate-500 dark:text-slate-400">
                {emptyText}
              </div>
            ) : (
              visibleOptions.map((opt, idx) => {
                const isActive = idx === activeIndex;
                const isExact = opt.tier === 'EXATO';
                const isSimilar = opt.tier === 'PARECIDO';
                return (
                  <button
                    key={opt.id}
                    id={`${listboxId}-opt-${idx}`}
                    data-option-index={idx}
                    role="option"
                    aria-selected={isActive}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => handleChooseOption(opt, 'click')}
                    className={`w-full px-3 py-2 text-left transition-colors cursor-pointer flex flex-col gap-0.5 ${
                      isActive
                        ? 'bg-blue-50 dark:bg-blue-950/60'
                        : isExact
                        ? 'bg-emerald-50/40 dark:bg-emerald-950/15 hover:bg-emerald-50 dark:hover:bg-emerald-950/35'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/70'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className={`text-[9px] font-bold uppercase tracking-wide shrink-0 ${
                            isExact
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isSimilar
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {TIER_LABEL[opt.tier]}
                        </span>
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white truncate">
                          <HighlightText text={opt.primaryText} query={value} />
                        </span>
                      </div>

                      {opt.metaRight && (
                        <span
                          className={`text-[10.5px] font-mono tabular-nums font-bold shrink-0 ${
                            opt.isWarning
                              ? 'text-rose-700 dark:text-rose-400'
                              : 'text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {opt.metaRight}
                        </span>
                      )}
                    </div>

                    {opt.secondaryText && (
                      <div className="text-[11px] text-slate-700 dark:text-slate-300 truncate">
                        <HighlightText text={opt.secondaryText} query={value} />
                      </div>
                    )}

                    {opt.metaSubline && (
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                        {opt.metaSubline}
                      </div>
                    )}
                  </button>
                );
              })
            )}

            {/* Paginação "Ver mais" (50 por página) */}
            {visibleOptions.length < totalResults && (
              <div className="p-1.5 bg-slate-50 dark:bg-slate-800/60 text-center">
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => setVisibleCount((c) => c + pageSize)}
                  className="w-full py-1.5 px-3 rounded-lg text-[11px] font-bold text-blue-700 dark:text-blue-300 hover:bg-blue-100/70 dark:hover:bg-blue-950/60 transition cursor-pointer"
                >
                  {t('modals.seeMorePlus')}{Math.min(pageSize, totalResults - visibleOptions.length)} {t('common.of')}{' '}
                  {totalResults - visibleOptions.length} {t('modals.remainingClose')}</button>
              </div>
            )}
          </div>,
          document.body
        )}
    </div>
  );
}

/* ============================================================================
 * HELPERS DE ADAPTAÇÃO PARA STOCK & EQUIPAMENTO NO SmartPicker
 * ============================================================================ */

export function mapStockResultsToPickerOptions(
  results: StockSearchResultItem[],
  displayMode: 'PN' | 'DESCRIPTION' = 'PN'
): SmartPickerOption<StockItem>[] {
  return results.map((r, idx) => {
    const it = r.item;
    const pn = String(it['N.S / PART NUMBER'] || it['PART NUMBER'] || '').trim() || 'SEM P/N';
    const desc = String(it['DESCRIPTION / SHORT TEXT'] || it['DESCRIPTION'] || '').trim() || 'Sem descrição';
    const uom = String(it['UN. M'] || it['UN'] || 'UN').trim();
    const whLabel = getWarehouseDisplayLabel(r.warehouse);
    const loc = String(it['LOCATION'] || '').trim();
    const brand = String(it['BRAND'] || '').trim();
    const crossRef = String(it['CROSS REFERENCE'] || '').trim();
    const otherNote =
      r.otherWarehouses.length > 0
        ? r.otherWarehouses.map((o) => `também ${o.label}: ${o.qty}`).join(' · ')
        : '';

    const metaParts = [
      `Armazém ${whLabel}`,
      loc ? `Loc: ${loc}` : '',
      brand ? brand : '',
      crossRef ? `Ref: ${crossRef}` : '',
      otherNote,
    ].filter(Boolean);

    return {
      id: `${it._id || idx}_${r.warehouse}_${pn}`,
      item: it,
      tier: r.tier,
      primaryText: displayMode === 'PN' ? pn : desc,
      secondaryText: displayMode === 'PN' ? desc : `P/N: ${pn}`,
      metaRight: `${r.stockQty} ${uom}`,
      metaSubline: metaParts.join(' · '),
      isWarning: r.stockQty <= 0,
    };
  });
}

export function mapEquipResultsToPickerOptions(
  results: EquipamentoSearchResultItem[],
  primaryField: 'FLEET' | 'ASSET' | 'PLATE' | 'ANY' = 'ANY'
): SmartPickerOption<EquipamentoRecord>[] {
  return results.map((r, idx) => {
    const eq = r.item;
    const fleet = String(eq['Fleet Nº'] || '').trim();
    const asset = String(eq['Asset Nº'] || '').trim();
    const plate = String(eq['Plate-Nº'] || '').trim();
    const serial = String(eq['Serial-Nº'] || '').trim();
    const brandModel = [eq.Brand, eq.Model].filter(Boolean).join(' ');
    const eqType = String(eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '').trim();
    const project = String(eq.PROJECT || eq['Current Location'] || '').trim();
    const situation = String(eq['ACTUAL SITUATION'] || eq.Condition || '').trim();
    const company = String(eq.COMPANY || '').trim();
    const locationCc = String(eq.LOCATION || '').trim();

    let primaryText = fleet || asset || plate || serial || 'Equipamento';
    if (primaryField === 'ASSET' && asset) primaryText = asset;
    else if (primaryField === 'PLATE' && plate) primaryText = plate;
    else if (primaryField === 'FLEET' && fleet) primaryText = fleet;

    const secondaryParts = [
      fleet && primaryField !== 'FLEET' ? `Fleet: ${fleet}` : '',
      asset && primaryField !== 'ASSET' ? `Asset: ${asset}` : '',
      plate && primaryField !== 'PLATE' ? `Matr: ${plate}` : '',
      brandModel,
      eqType,
    ].filter(Boolean);

    const metaSubParts = [
      serial ? `Série: ${serial}` : '',
      project ? `Proj: ${project}` : '',
      locationCc ? `CC: ${locationCc}` : '',
      company ? `Emp: ${company}` : '',
    ].filter(Boolean);

    const warn = Boolean(getEquipmentSituationWarning(eq));

    return {
      id: `${eq.equipmentKey || eq._id || idx}_${fleet}_${asset}_${plate}`,
      item: eq,
      tier: r.tier,
      primaryText,
      secondaryText: secondaryParts.join(' · '),
      metaRight: situation || project || '',
      metaSubline: metaSubParts.join(' · '),
      isWarning: warn,
    };
  });
}

/* ============================================================================
 * WRAPPERS CONVENIENTES PARA STOCK E EQUIPAMENTO (COMPACTOS)
 * ============================================================================ */

export interface StockSmartPickerProps {
  value: string;
  onChange: (val: string) => void;
  onSelectStock: (item: StockItem, meta: { reason: 'click' | 'enter' | 'paste' | 'scanner' }) => void;
  onAutoExactStock?: (item: StockItem) => void;
  onClearExactStock?: () => void;
  stockIndex: StockSearchIndex;
  displayMode?: 'PN' | 'DESCRIPTION';
  matchDescriptionExact?: boolean;
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  required?: boolean;
  disabled?: boolean;
  showSearchIcon?: boolean;
  ariaLabel?: string;
  keepOpenOnSingleExact?: boolean;
  disableAutoSelect?: boolean;
}

export const StockSmartPicker: React.FC<StockSmartPickerProps> = ({
  value,
  onChange,
  onSelectStock,
  onAutoExactStock,
  onClearExactStock,
  stockIndex,
  displayMode = 'PN',
  matchDescriptionExact = true,
  placeholder,
  className,
  inputClassName,
  required,
  disabled,
  showSearchIcon,
  ariaLabel,
  keepOpenOnSingleExact = false,
  disableAutoSelect = false,
}) => {
  // Pesquisamos até 500 itens no índice já ordenado; SmartPicker pagina visualmente de 50 em 50
  const searchRes = useMemo(
    () =>
      searchStocksSmart(stockIndex, value, {
        limit: 500,
        matchDescriptionExact,
      }),
    [stockIndex, value, matchDescriptionExact]
  );

  const options = useMemo(
    () => mapStockResultsToPickerOptions(searchRes.displayResults, displayMode),
    [searchRes.displayResults, displayMode]
  );

  return (
    <SmartPicker<StockItem>
      value={value}
      onChange={onChange}
      onSelect={onSelectStock}
      onAutoExactMatch={onAutoExactStock}
      onClearExactMatch={onClearExactStock}
      placeholder={placeholder}
      className={className}
      inputClassName={inputClassName}
      required={required}
      disabled={disabled}
      showSearchIcon={showSearchIcon}
      ariaLabel={ariaLabel}
      options={options}
      exactCount={searchRes.exactMatches.length}
      hasMultipleExact={searchRes.hasMultipleExact}
      showNoExactWarning={searchRes.showNoExactWarning}
      autoSelectItem={searchRes.autoSelectItem}
      totalResults={searchRes.totalResults}
      pageSize={50}
      keepOpenOnSingleExact={keepOpenOnSingleExact}
      disableAutoSelect={disableAutoSelect}
    />
  );
};

export interface EquipmentSmartPickerProps {
  value: string;
  onChange: (val: string) => void;
  onSelectEquipment: (eq: EquipamentoRecord, meta: { reason: 'click' | 'enter' | 'paste' | 'scanner' }) => void;
  onAutoExactEquipment?: (eq: EquipamentoRecord) => void;
  onClearExactEquipment?: () => void;
  equipIndex: EquipamentoSearchIndex;
  primaryField?: 'FLEET' | 'ASSET' | 'PLATE' | 'ANY';
  placeholder?: string;
  className?: string;
  inputClassName?: string;
  required?: boolean;
  disabled?: boolean;
  showSearchIcon?: boolean;
  ariaLabel?: string;
}

export const EquipmentSmartPicker: React.FC<EquipmentSmartPickerProps> = ({
  value,
  onChange,
  onSelectEquipment,
  onAutoExactEquipment,
  onClearExactEquipment,
  equipIndex,
  primaryField = 'ANY',
  placeholder,
  className,
  inputClassName,
  required,
  disabled,
  showSearchIcon,
  ariaLabel,
}) => {
  const searchRes = useMemo(
    () =>
      searchEquipamentosSmart(equipIndex, value, {
        limit: 500,
      }),
    [equipIndex, value]
  );

  const options = useMemo(
    () => mapEquipResultsToPickerOptions(searchRes.displayResults, primaryField),
    [searchRes.displayResults, primaryField]
  );

  return (
    <SmartPicker<EquipamentoRecord>
      value={value}
      onChange={onChange}
      onSelect={onSelectEquipment}
      onAutoExactMatch={onAutoExactEquipment}
      onClearExactMatch={onClearExactEquipment}
      placeholder={placeholder}
      className={className}
      inputClassName={inputClassName}
      required={required}
      disabled={disabled}
      showSearchIcon={showSearchIcon}
      ariaLabel={ariaLabel}
      options={options}
      exactCount={searchRes.exactMatches.length}
      hasMultipleExact={searchRes.hasMultipleExact}
      showNoExactWarning={searchRes.showNoExactWarning}
      autoSelectItem={searchRes.autoSelectItem}
      totalResults={searchRes.totalResults}
      pageSize={50}
    />
  );
};
