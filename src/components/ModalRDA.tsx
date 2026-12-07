import React, { useState, useMemo } from 'react';
import { X, ClipboardList, Save, RefreshCw, AlertCircle } from 'lucide-react';
import {
  RDARecord,
  StockCategory,
  RequisitanteRecord,
  RDA_CLASS_OPTIONS,
  RDA_EQUIPMENT_TYPES,
  RDA_CATEGORIES,
  RDA_PURCHASE_SITES,
  RDA_STATUS_OPTIONS,
} from '../types';
import { useLanguage } from '../i18n/LanguageContext';
import { extractRequisitantesFromDatabase, filterRequisitantesByArea, formatRequisitanteWithCargo } from '../utils/requisitanteUtils';
import { sheetsService } from '../services/sheetsService';
import { formatRdaDateOfficial, extractProjectNumber } from '../services/excelService';

interface ModalRDAProps {
  isOpen: boolean;
  onClose: () => void;
  onSubmit: (rda: Partial<RDARecord>) => Promise<{ success: boolean; error?: string }>;
  requestorDefault: string;
  existingRequisitantes?: RequisitanteRecord[];
  activeWarehouseContext?: 'PEMBA' | 'AFUNGI' | 'MAPUTO' | 'ALL';
}

export const ModalRDA: React.FC<ModalRDAProps> = ({
  isOpen,
  onClose,
  onSubmit,
  requestorDefault,
  existingRequisitantes = [],
  activeWarehouseContext = 'PEMBA',
}) => {
  const { t } = useLanguage();

  const dynamicRdaCategories = useMemo(() => {
    const set = new Set<string>();
    RDA_CATEGORIES.forEach((c) => set.add(c));
    const rdas = sheetsService.getDatabase()?.rda || [];
    rdas.forEach((r) => {
      const cat = String(r['CATEGORIA'] || r.CATEGORIA || '').trim().toUpperCase();
      if (cat && cat !== '-' && cat !== '--' && cat !== 'N/A' && cat !== 'NULL' && cat !== 'UNDEFINED') {
        set.add(cat);
      }
    });
    return Array.from(set).sort();
  }, []);

  const todayStr = new Date().toISOString().slice(0, 10);

  const [rdaDate, setRdaDate] = useState(todayStr);
  const [nRDA, setNRDA] = useState('');
  const [requestor, setRequestor] = useState(requestorDefault || '');
  const [poNo, setPoNo] = useState('');
  const [poDate, setPoDate] = useState('');
  const [project, setProject] = useState('8900');
  const [daysWaiting, setDaysWaiting] = useState<number | ''>(0);
  const [assetNo, setAssetNo] = useState('');
  const [classRda, setClassRda] = useState<string>('CON');
  const [description, setDescription] = useState('');
  const [brand, setBrand] = useState('');
  const [partNumber, setPartNumber] = useState('');
  const [machineBrandModel, setMachineBrandModel] = useState('');
  const [typeEquipment, setTypeEquipment] = useState<string>('EQUIP. APOIO E MANUTENÇAO');
  const [fleetNo, setFleetNo] = useState('');
  const [qtdRequested, setQtdRequested] = useState<number | ''>(1);
  const [qtdReceived, setQtdReceived] = useState<number | ''>(0);
  const [unM, setUnM] = useState('UN');
  const [categoria, setCategoria] = useState<string>('CONSUMABLES & GENERAL PARTS');
  const [supplierName, setSupplierName] = useState('');
  const [purchaseSite, setPurchaseSite] = useState<string>('PEMBA');
  const [status, setStatus] = useState<string>('M.PEDENTE');
  const [location, setLocation] = useState(() => (activeWarehouseContext === 'AFUNGI' ? 'AFUNGI' : activeWarehouseContext === 'MAPUTO' ? 'MAPUTO' : 'PEMBA'));
  const [observations, setObservations] = useState('');

  const unifiedRequisitantes = useMemo(() => {
    const base =
      existingRequisitantes && existingRequisitantes.length > 0
        ? existingRequisitantes
        : extractRequisitantesFromDatabase(sheetsService.getDatabase());
    const targetArea = location && location.trim() ? location : activeWarehouseContext;
    return filterRequisitantesByArea(base, targetArea, { onlyActive: true });
  }, [existingRequisitantes, location, activeWarehouseContext]);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const qtdReqNum = Number(qtdRequested) || 0;
  const qtdRecNum = Number(qtdReceived) || 0;
  const qtdPending = Math.max(0, qtdReqNum - qtdRecNum);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nRDA.trim()) {
      setErrorMessage(t('modal.errorRdaNumber'));
      return;
    }
    if (!description.trim()) {
      setErrorMessage(t('modal.errorDescRequired'));
      return;
    }

    setErrorMessage('');
    setIsSubmitting(true);

    const formattedRdaDate = formatRdaDateOfficial(rdaDate);
    const cleanProjectNo = extractProjectNumber(project);
    const combinedMachineBrandModel = brand && typeEquipment ? `${brand} - ${typeEquipment}` : brand || typeEquipment || machineBrandModel;

    const rdaRecord: Partial<RDARecord> = {
      'RDA DATE': formattedRdaDate,
      'Nº RDA': nRDA.trim(),
      'REQUESTOR': requestor.trim(),
      'PO Nº': poNo.trim(),
      'PO DATE': poDate ? formatRdaDateOfficial(poDate, true) : '',
      'PROJECT': cleanProjectNo,
      'DAYS OF WAITING PO': '',
      'ASSET Nº': assetNo,
      'CLASS RDA': classRda,
      'DESCRIPTION / SHORT TEXT': description,
      'BRAND': brand,
      'N.S PART NUMBER': partNumber,
      'MACHINE BRAND & MODEL': combinedMachineBrandModel,
      'TYPE OF EQUIPMENT': typeEquipment,
      'FLEET Nº': fleetNo,
      'QTD REQUESTED': qtdReqNum,
      'QTD RECEIVED': qtdRecNum,
      'QTD PENDING': qtdPending,
      'UN. M': unM,
      'CATEGORIA': categoria,
      'SUPPLIER NAME': supplierName,
      'PURCHASE SITE': purchaseSite,
      'STATUS': status,
      'LOCATION': location,
      'OBSERVATIONS': observations,
    };

    const res = await onSubmit(rdaRecord);
    setIsSubmitting(false);

    if (res.success) {
      onClose();
    } else {
      setErrorMessage(res.error || t('modal.errorSaveRda'));
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="relative w-full max-w-3xl bg-white rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-6">
        {/* Modal Header */}
        <div className="flex items-center justify-between p-5 bg-linear-to-r from-blue-600 to-blue-700 text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-white/20 flex items-center justify-center">
              <ClipboardList className="w-6 h-6 text-white" />
            </div>
            <div>
              <h3 className="text-base font-bold text-white leading-tight">
                {t('modal.rdaTitle')}
              </h3>
              <p className="text-xs text-blue-100">
                {t('modal.rdaSubtitle')}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-blue-100 hover:text-white hover:bg-white/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} className="p-5 lg:p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {errorMessage && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('rda.number')} *</label>
              <input
                type="text"
                value={nRDA}
                onChange={(e) => setNRDA(e.target.value)}
                placeholder="Ex: RDA-8900-24"
                required
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-bold"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('table.status')}</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-semibold uppercase"
              >
                {RDA_STATUS_OPTIONS.map((st) => (
                  <option key={`modal-status-${st}`} value={st}>
                    {st}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">{t('modal.requestor')}</label>
              <input
                type="text"
                list="rda-requisitantes-datalist"
                value={requestor}
                onChange={(e) => {
                  const val = e.target.value;
                  const found = unifiedRequisitantes.find(
                    (r) =>
                      r.nome.toLowerCase() === val.toLowerCase() ||
                      formatRequisitanteWithCargo(r.nome, r.cargo).toLowerCase() === val.toLowerCase()
                  );
                  if (found && !val.includes('(')) {
                    setRequestor(formatRequisitanteWithCargo(found.nome, found.cargo));
                  } else {
                    setRequestor(val);
                  }
                }}
                onBlur={() => {
                  if (requestor && !requestor.includes('(')) {
                    const found = unifiedRequisitantes.find(
                      (r) => r.nome.toLowerCase() === requestor.toLowerCase()
                    );
                    if (found) {
                      setRequestor(formatRequisitanteWithCargo(found.nome, found.cargo));
                    }
                  }
                }}
                placeholder={t('modals.selectOrTypeNameRole')}
                className="w-full text-xs p-2.5 bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-lg outline-none focus:border-blue-500 font-medium text-slate-900 dark:text-white"
              />
              <datalist id="rda-requisitantes-datalist">
                {unifiedRequisitantes.map((r) => {
                  const formatted = formatRequisitanteWithCargo(r.nome, r.cargo);
                  return <option key={r.id || formatted} value={formatted} />;
                })}
              </datalist>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('rda.poNumber')}</label>
              <input
                type="text"
                value={poNo}
                onChange={(e) => setPoNo(e.target.value)}
                placeholder="Ex: PO-10842"
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modals.poDateUpper')}</label>
              <input
                type="date"
                value={poDate}
                onChange={(e) => setPoDate(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 uppercase tracking-wide">
              {t('modal.description')}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {t('table.description')} *
                </label>
                <input
                  type="text"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('modal.descPlaceholder')}
                  required
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none focus:border-blue-500 font-medium"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.brand')}</label>
                <input
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="Ex: KOMATSU, CAT"
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-amber-700 mb-1">CLASS RDA *</label>
                <select
                  value={classRda}
                  onChange={(e) => setClassRda(e.target.value)}
                  className="w-full text-xs p-2.5 bg-white border border-amber-300 rounded-lg outline-none font-bold text-amber-800 uppercase"
                >
                  {RDA_CLASS_OPTIONS.map((c) => (
                    <option key={`modal-class-${c}`} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-sky-700 mb-1">TYPE OF EQUIPMENT *</label>
                <select
                  value={typeEquipment}
                  onChange={(e) => setTypeEquipment(e.target.value)}
                  className="w-full text-xs p-2.5 bg-white border border-sky-300 rounded-lg outline-none font-semibold text-sky-800 uppercase"
                >
                  {RDA_EQUIPMENT_TYPES.map((eq) => (
                    <option key={`modal-eq-${eq}`} value={eq}>
                      {eq}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.partNumber')}</label>
                <input
                  type="text"
                  value={partNumber}
                  onChange={(e) => setPartNumber(e.target.value)}
                  placeholder={t('modals.itemPnPlaceholder')}
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.category')}</label>
                <select
                  value={categoria}
                  onChange={(e) => setCategoria(e.target.value)}
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none font-semibold uppercase"
                >
                  {dynamicRdaCategories.map((cat) => (
                    <option key={`modal-cat-${cat}`} value={cat}>
                      {cat}
                    </option>
                  ))}
                  {categoria && !dynamicRdaCategories.includes(categoria.toUpperCase()) && (
                    <option value={categoria}>{categoria.toUpperCase()}</option>
                  )}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.fleet')}</label>
                <input
                  type="text"
                  value={fleetNo}
                  onChange={(e) => setFleetNo(e.target.value)}
                  placeholder="Ex: FLT-004"
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.quantityReq')} *</label>
                <input
                  type="number"
                  min="1"
                  value={qtdRequested}
                  onChange={(e) => setQtdRequested(e.target.value ? Number(e.target.value) : '')}
                  required
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none font-bold text-blue-700"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.quantityRec')}</label>
                <input
                  type="number"
                  min="0"
                  value={qtdReceived}
                  onChange={(e) => setQtdReceived(e.target.value ? Number(e.target.value) : '')}
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('rda.reqRecPend')}</label>
                <div className="w-full text-xs p-2.5 bg-slate-100 border border-slate-200 rounded-lg font-bold text-slate-800">
                  {qtdPending}
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.uom')}</label>
                <input
                  type="text"
                  value={unM}
                  onChange={(e) => setUnM(e.target.value)}
                  placeholder="UN"
                  className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.supplier')}</label>
              <input
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder={t('table.supplier')}
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-emerald-700 mb-1">PURCHASE SITE *</label>
              <select
                value={purchaseSite}
                onChange={(e) => setPurchaseSite(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-emerald-300 rounded-lg outline-none font-bold text-emerald-800 uppercase"
              >
                {RDA_PURCHASE_SITES.map((site) => (
                  <option key={`modal-site-${site}`} value={site}>
                    {site}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.location')}</label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">{t('modal.observations')}</label>
            <input
              type="text"
              value={observations}
              onChange={(e) => setObservations(e.target.value)}
              placeholder={t('modal.notesPlaceholder')}
              className="w-full text-xs p-2.5 bg-white border border-slate-300 rounded-lg outline-none"
            />
          </div>

          {/* Modal Actions */}
          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-slate-600 hover:text-slate-800 hover:bg-slate-100 rounded-lg transition cursor-pointer"
            >
              {t('common.cancel')}
            </button>
            <button
              id="submit-modal-rda-btn"
              type="submit"
              disabled={isSubmitting}
              className="flex items-center gap-2 px-5 py-2 text-xs font-bold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-md shadow-blue-600/25 transition disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{t('modal.saving')}</span>
                </>
              ) : (
                <>
                  <Save className="w-4 h-4" />
                  <span>{t('modal.submitRda')}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
