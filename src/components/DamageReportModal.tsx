import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Printer,
  Download,
  FileText,
  RefreshCw,
  Clock,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Wrench,
  Search,
  ExternalLink,
} from 'lucide-react';
import { EquipamentoRecord, RequisitanteRecord } from '../types';
import {
  ConditionBeforeUseKey,
  DAMAGE_REPORT_I18N,
  DamagedItemTypeKey,
  DamageReportFormData,
  DamageReportLanguage,
  EmployeeRoleKey,
  ORIGINAL_TEMPLATE_PATHS,
  buildInitialDamageReportData,
  commitDamageReportSeq,
  commitDamageReportSeqToServer,
  formatDateDisplay,
  formatReportNoDisplay,
  formatTimeDisplay,
  generateDamageReportPdf,
  getNowMaputoParts,
  peekNextDamageReportSeq,
  syncNextDamageReportSeqFromServer,
} from '../utils/damageReportPdf';
import { useLanguage } from '../i18n/LanguageContext';

interface DamageReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialEquipment?: EquipamentoRecord | null;
  equipamentos?: EquipamentoRecord[];
  requisitantes?: RequisitanteRecord[];
  activeWarehouseContext?: string;
  currentUserName?: string;
  initialLanguage?: DamageReportLanguage;
}

const CheckboxGlyph: React.FC<{ checked?: boolean; small?: boolean }> = ({
  checked = false,
  small = false,
}) => (
  <span
    className={`inline-flex items-center justify-center align-middle border border-[#222222] bg-white leading-none select-none shrink-0 ${
      small ? 'w-[9px] h-[9px] text-[8px]' : 'w-[10.5px] h-[10.5px] text-[9px]'
    }`}
  >
    {checked ? <span className="font-black text-[#EB5A0C] leading-none">✓</span> : null}
  </span>
);

interface PrintableSheetsProps {
  data: DamageReportFormData;
  lang: DamageReportLanguage;
  blankMode: boolean;
  activeSheetFilter?: 'both' | '1' | '2';
}

const PrintableDamageReportSheets: React.FC<PrintableSheetsProps> = ({
  data,
  lang,
  blankMode,
  activeSheetFilter = 'both',
}) => {
  const t = DAMAGE_REPORT_I18N[lang];
  const val = (v: string) => (blankMode ? '' : String(v || '').trim());

  const reportNoDisplay = formatReportNoDisplay(
    data.reportNumberSeq,
    data.reportYearShort,
    blankMode
  );
  const dateDisplay = formatDateDisplay(data.dateIso, blankMode);
  const timeDisplay = formatTimeDisplay(data.timeStr, blankMode);
  const dmgDateDisplay = formatDateDisplay(data.damageDateIso, blankMode);
  const dmgTimeDisplay = formatTimeDisplay(data.damageTimeStr, blankMode);

  const renderBrandHeader = (subtitle: string) => (
    <div className="mb-2.5">
      <div className="flex items-end justify-between gap-4 pb-1.5">
        {/* Official RENCO wordmark matching the PDF template (italic bold orange on white) */}
        <div
          className="font-black italic tracking-tight text-[#EB5A0C] leading-none select-none"
          style={{ fontSize: '30px', fontFamily: 'Arial, Helvetica, sans-serif' }}
        >
          RENCO
        </div>
        <div className="text-right leading-tight">
          <div className="text-[14.5px] font-black text-[#222222] tracking-tight">
            {t.title}
          </div>
          <div className="text-[9.5px] font-bold text-[#EB5A0C] mt-0.5">{subtitle}</div>
        </div>
      </div>
      <div className="h-[2.5px] w-full bg-[#EB5A0C]" />
    </div>
  );

  const renderMetaBar = (fourthLabel: string, fourthValue: string) => (
    <table className="w-full border-collapse text-[10px] mb-2 table-fixed">
      <thead>
        <tr className="bg-[#FBF2EB] text-[#222222] font-bold text-left">
          <th className="border border-[#BDBDBD] px-2 py-1 w-[23%]">{t.meta.reportNo}</th>
          <th className="border border-[#BDBDBD] px-2 py-1 w-[24%]">{t.meta.date}</th>
          <th className="border border-[#BDBDBD] px-2 py-1 w-[17%]">{t.meta.time}</th>
          <th className="border border-[#BDBDBD] px-2 py-1 w-[36%]">{fourthLabel}</th>
        </tr>
      </thead>
      <tbody>
        <tr className="bg-white text-[#1A1A1A]">
          <td className="border border-[#BDBDBD] px-2 py-1.5 font-bold font-mono tabular-nums">
            {reportNoDisplay}
          </td>
          <td className="border border-[#BDBDBD] px-2 py-1.5 font-mono tabular-nums">
            {dateDisplay}
          </td>
          <td className="border border-[#BDBDBD] px-2 py-1.5 font-mono tabular-nums">
            {timeDisplay}
          </td>
          <td className="border border-[#BDBDBD] px-2 py-1.5 font-semibold">
            {val(fourthValue)}
          </td>
        </tr>
      </tbody>
    </table>
  );

  const renderSectionTitle = (title: string) => (
    <div className="bg-[#EB5A0C] text-white font-bold text-[10.5px] px-2 py-0.5 leading-snug">
      {title}
    </div>
  );

  const showSheet1 = activeSheetFilter === 'both' || activeSheetFilter === '1';
  const showSheet2 = activeSheetFilter === 'both' || activeSheetFilter === '2';

  return (
    <>
      {/* ==================== SHEET 1 OF 2 ==================== */}
      {showSheet1 && (
        <div
          className="damage-report-page bg-white text-[#1A1A1A] mx-auto shadow-lg print:shadow-none"
          style={{
            width: '210mm',
            minHeight: '297mm',
            padding: '10mm 12mm',
            fontFamily: 'Arial, Helvetica, sans-serif',
            boxSizing: 'border-box',
            pageBreakAfter: showSheet2 ? 'always' : 'auto',
            breakAfter: showSheet2 ? 'page' : 'auto',
          }}
        >
          {renderBrandHeader(t.sheet1Subtitle)}
          {renderMetaBar(t.meta.warehouse, data.warehouseWorkshop)}

          {/* 1. Identificação do Colaborador */}
          <div className="mb-2">
            {renderSectionTitle(t.s1.heading)}
            <table className="w-full border-collapse text-[10px]">
              <tbody>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1 w-[29%]">
                    {t.s1.fullName}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-semibold">
                    {val(data.employeeName)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1 align-middle">
                    {t.s1.role}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1.5">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px]">
                      <span className="inline-flex items-center gap-1">
                        {t.s1.roles.mechanic}{' '}
                        <CheckboxGlyph checked={!blankMode && data.employeeRole === 'mechanic'} />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s1.roles.electro_mechanic}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.employeeRole === 'electro_mechanic'}
                        />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s1.roles.metalworker}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.employeeRole === 'metalworker'}
                        />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s1.roles.helper}{' '}
                        <CheckboxGlyph checked={!blankMode && data.employeeRole === 'helper'} />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s1.roles.other}{' '}
                        <span className="inline-block border-b border-[#444] min-w-[90px] px-1 font-semibold">
                          {!blankMode && data.employeeRole === 'other'
                            ? data.employeeRoleOther
                            : ''}
                        </span>
                      </span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s1.supervisor}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-semibold">
                    {val(data.supervisorName)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 2. Identificação do Item Danificado */}
          <div className="mb-2">
            {renderSectionTitle(t.s2.heading)}
            <table className="w-full border-collapse text-[10px]">
              <tbody>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1 w-[29%]">
                    {t.s2.internalCode}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-mono font-semibold">
                    {val(data.internalCode)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.description}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-semibold">
                    {val(data.itemDescription)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.brandModel}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1">
                    {val(data.brandModel)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.serialNo}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-mono">
                    {val(data.serialNo)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.type}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[9.5px]">
                      <span className="inline-flex items-center gap-1">
                        {t.s2.types.hand_tool}{' '}
                        <CheckboxGlyph checked={!blankMode && data.itemType === 'hand_tool'} />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.types.power_tool}{' '}
                        <CheckboxGlyph checked={!blankMode && data.itemType === 'power_tool'} />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.types.equipment}{' '}
                        <CheckboxGlyph checked={!blankMode && data.itemType === 'equipment'} />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.types.part_component}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.itemType === 'part_component'}
                        />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.types.measuring_instrument}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.itemType === 'measuring_instrument'}
                        />
                      </span>
                    </div>
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.quantity}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 tabular-nums">
                    {val(data.quantityDamaged)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.acquisitionDate}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 tabular-nums">
                    {val(data.acquisitionDate)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s2.condition}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[9.5px]">
                      <span className="inline-flex items-center gap-1">
                        {t.s2.conditions.new}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.conditionBeforeUse === 'new'}
                        />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.conditions.good}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.conditionBeforeUse === 'good'}
                        />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.conditions.fair}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.conditionBeforeUse === 'fair'}
                        />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.s2.conditions.already_worn}{' '}
                        <CheckboxGlyph
                          checked={!blankMode && data.conditionBeforeUse === 'already_worn'}
                        />
                      </span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 3. Circunstâncias da Ocorrência */}
          <div className="mb-2">
            {renderSectionTitle(t.s3.heading)}
            <table className="w-full border-collapse text-[10px]">
              <tbody>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1 w-[29%]">
                    {t.s3.dateTime}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-mono tabular-nums">
                    {dmgDateDisplay} &nbsp; {t.s3.atWord} &nbsp; {dmgTimeDisplay}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s3.exactLocation}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1">
                    {val(data.exactLocation)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1 leading-tight">
                    {t.s3.vehicleMachine}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-semibold">
                    {val(data.vehicleMachine)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1">
                    {t.s3.workOrder}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1 font-mono">
                    {val(data.workOrderNo)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 4. Tipo de Dano */}
          <div className="mb-2">
            {renderSectionTitle(t.s4.heading)}
            <div className="pt-1.5 pb-1 text-[9.5px] space-y-1">
              <div className="grid grid-cols-4 gap-1">
                {t.s4.row1.map((item) => (
                  <div key={item} className="flex items-center gap-1.5">
                    <CheckboxGlyph small />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-4 gap-1">
                {t.s4.row2.map((item) => (
                  <div key={item} className="flex items-center gap-1.5">
                    <CheckboxGlyph small />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
              <div className="flex items-center gap-5">
                {t.s4.row3.map((item) => (
                  <div key={item} className="flex items-center gap-1.5">
                    <CheckboxGlyph small />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* 5. Causas Prováveis */}
          <div className="mb-2">
            {renderSectionTitle(t.s5.heading)}
            <table className="w-full border-collapse text-[8.8px] mt-0.5 table-fixed">
              <thead>
                <tr className="bg-[#222222] text-white font-bold text-left">
                  {t.s5.cols.map((col) => (
                    <th key={col.title} className="border border-[#BDBDBD] px-1.5 py-1">
                      {col.title}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white align-top">
                  {t.s5.cols.map((col) => (
                    <td
                      key={col.title}
                      className="border border-[#BDBDBD] px-1.5 py-1.5 space-y-1 leading-tight"
                    >
                      {col.items.map((item) => (
                        <div key={item} className="flex items-start gap-1">
                          <span className="mt-0.5">
                            <CheckboxGlyph small />
                          </span>
                          <span>{item}</span>
                        </div>
                      ))}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
            <div className="mt-1.5 text-[9.8px]">
              <div className="font-bold text-[#222222]">{t.s5.mainCause}</div>
              <div className="border-b border-[#BDBDBD] h-6" />
            </div>
          </div>

          {/* 6. Descrição Detalhada do Ocorrido */}
          <div className="mb-2">
            {renderSectionTitle(t.s6.heading)}
            <div className="italic text-[9px] text-[#4A4A4A] mt-0.5">{t.s6.hint}</div>
            <div className="border-b border-[#BDBDBD] h-5" />
            <div className="border-b border-[#BDBDBD] h-5" />
          </div>

          {/* 7. Declaração do Colaborador */}
          <div className="mb-2">
            {renderSectionTitle(t.s7.heading)}
            <div className="text-[9.2px] leading-snug mt-1 text-[#1A1A1A]">
              <p>{t.s7.line1}</p>
              <p>{t.s7.line2}</p>
            </div>
          </div>

          {/* 8. Assinaturas */}
          <div>
            {renderSectionTitle(t.s8.heading)}
            <table className="w-full border-collapse text-[9.5px] mt-0.5 table-fixed">
              <thead>
                <tr className="bg-[#222222] text-white font-bold text-left">
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[23%]">{t.s8.colRole}</th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[26%]">{t.s8.colName}</th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[30%]">
                    {t.s8.colSignature}
                  </th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[21%]">{t.s8.colDate}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white h-8">
                  <td className="border border-[#BDBDBD] px-2 py-1 font-bold">
                    {t.s8.rowEmployee}
                  </td>
                  <td className="border border-[#BDBDBD] px-2 py-1">{val(data.employeeName)}</td>
                  <td className="border border-[#BDBDBD] px-2 py-1" />
                  <td className="border border-[#BDBDBD] px-2 py-1 text-center font-mono">
                    ____ / ____ / ____
                  </td>
                </tr>
                <tr className="bg-white h-8">
                  <td className="border border-[#BDBDBD] px-2 py-1 font-bold">
                    {t.s8.rowSupervisor}
                  </td>
                  <td className="border border-[#BDBDBD] px-2 py-1">{val(data.supervisorName)}</td>
                  <td className="border border-[#BDBDBD] px-2 py-1" />
                  <td className="border border-[#BDBDBD] px-2 py-1 text-center font-mono">
                    ____ / ____ / ____
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ==================== SHEET 2 OF 2 ==================== */}
      {showSheet2 && (
        <div
          className="damage-report-page bg-white text-[#1A1A1A] mx-auto shadow-lg print:shadow-none"
          style={{
            width: '210mm',
            minHeight: '297mm',
            padding: '10mm 12mm',
            fontFamily: 'Arial, Helvetica, sans-serif',
            boxSizing: 'border-box',
          }}
        >
          {renderBrandHeader(t.sheet2Subtitle)}
          {renderMetaBar(t.meta.storekeeper, data.storekeeperName)}

          {/* 1. Referência da Folha 1 */}
          <div className="mb-2.5">
            {renderSectionTitle(t.p2s1.heading)}
            <table className="w-full border-collapse text-[10px]">
              <tbody>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1.5 w-[31%]">
                    {t.p2s1.employeeName}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1.5 font-semibold">
                    {val(data.employeeName)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1.5 leading-tight">
                    {t.p2s1.internalCode}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1.5 font-mono font-semibold">
                    {val(data.internalCode)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1.5">
                    {t.p2s1.description}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1.5 font-semibold">
                    {val(data.itemDescription)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1.5">
                    {t.p2s1.workOrder}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1.5 font-mono">
                    {val(data.workOrderNo)}
                  </td>
                </tr>
                <tr>
                  <td className="border border-[#BDBDBD] bg-[#FBF2EB] font-bold px-2 py-1.5">
                    {t.p2s1.receivedAtWarehouse}
                  </td>
                  <td className="border border-[#BDBDBD] bg-white px-2 py-1.5 text-[9.8px]">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="inline-flex items-center gap-1">
                        {t.p2s1.yes} <CheckboxGlyph />
                      </span>
                      <span className="inline-flex items-center gap-1">
                        {t.p2s1.no} <CheckboxGlyph />
                      </span>
                      <span>
                        {t.p2s1.condition} ____________________________________
                      </span>
                    </div>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* 2. Avaliação do Dano */}
          <div className="mb-2.5">
            {renderSectionTitle(t.p2s2.heading)}
            <table className="w-full border-collapse text-[10px] mt-0.5">
              <thead>
                <tr className="bg-[#222222] text-white font-bold text-left">
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[19%]">
                    {t.p2s2.colSeverity}
                  </th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[65%]">
                    {t.p2s2.colDescription}
                  </th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[16%] text-center">
                    {t.p2s2.colTick}
                  </th>
                </tr>
              </thead>
              <tbody>
                {t.p2s2.rows.map(([sev, desc]) => (
                  <tr key={sev} className="bg-white">
                    <td className="border border-[#BDBDBD] px-2 py-1.5 font-bold">{sev}</td>
                    <td className="border border-[#BDBDBD] px-2 py-1.5">{desc}</td>
                    <td className="border border-[#BDBDBD] px-2 py-1.5 text-center">
                      <CheckboxGlyph />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-2 space-y-1.5 text-[9.6px]">
              <div className="flex items-center flex-wrap gap-2">
                <strong className="text-[#222222]">{t.p2s2.qAccident}</strong>
                <span className="inline-flex items-center gap-1">
                  {t.p2s2.no} <CheckboxGlyph small />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t.p2s2.yes} <CheckboxGlyph small />
                </span>
                <span>→ {t.p2s2.details}</span>
                <span className="flex-1 border-b border-[#444] min-w-[120px] h-3" />
              </div>
              <div className="flex items-center flex-wrap gap-2">
                <strong className="text-[#222222]">{t.p2s2.qOtherDamage}</strong>
                <span className="inline-flex items-center gap-1">
                  {t.p2s2.no} <CheckboxGlyph small />
                </span>
                <span className="inline-flex items-center gap-1">
                  {t.p2s2.yes} <CheckboxGlyph small />
                </span>
                <span>→ {t.p2s2.details}</span>
                <span className="flex-1 border-b border-[#444] min-w-[120px] h-3" />
              </div>
            </div>
          </div>

          {/* 3. Destino do Item e Custos */}
          <div className="mb-2.5">
            {renderSectionTitle(t.p2s3.heading)}
            <div className="pt-1.5 pb-1.5 text-[9.6px] space-y-1">
              <div className="grid grid-cols-3 gap-2">
                {t.p2s3.optionsRow1.map((opt) => (
                  <div key={opt} className="flex items-center gap-1.5">
                    <CheckboxGlyph small />
                    <span>{opt}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {t.p2s3.optionsRow2.map((opt) => (
                  <div key={opt} className="flex items-center gap-1.5">
                    <CheckboxGlyph small />
                    <span>{opt}</span>
                  </div>
                ))}
              </div>
            </div>

            <table className="w-full border-collapse text-[10px]">
              <thead>
                <tr className="bg-[#222222] text-white font-bold text-left">
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[63%]">{t.p2s3.colCosts}</th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[37%]">{t.p2s3.colAmount}</th>
                </tr>
              </thead>
              <tbody>
                {t.p2s3.costRows.map((row, i) => (
                  <tr key={row} className="bg-white">
                    <td
                      className={`border border-[#BDBDBD] px-2 py-1.5 ${
                        i === 3 ? 'font-bold' : ''
                      }`}
                    >
                      {row}
                    </td>
                    <td className="border border-[#BDBDBD] px-2 py-1.5" />
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 4. Responsabilização e Decisão */}
          <div className="mb-2.5">
            {renderSectionTitle(t.p2s4.heading)}
            <table className="w-full border-collapse text-[10px] mt-0.5">
              <thead>
                <tr className="bg-[#222222] text-white font-bold text-left">
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[84%]">
                    {t.p2s4.colDecision}
                  </th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[16%] text-center">
                    {t.p2s4.colTick}
                  </th>
                </tr>
              </thead>
              <tbody>
                {t.p2s4.decisions.map((dec) => (
                  <tr key={dec} className="bg-white">
                    <td className="border border-[#BDBDBD] px-2 py-1.5">{dec}</td>
                    <td className="border border-[#BDBDBD] px-2 py-1.5 text-center">
                      <CheckboxGlyph />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="mt-2 text-[9.8px]">
              <div className="font-bold text-[#222222]">{t.p2s4.remarks}</div>
              <div className="border-b border-[#BDBDBD] h-7" />
              <div className="border-b border-[#BDBDBD] h-7" />
            </div>
          </div>

          {/* 5. Assinaturas */}
          <div>
            {renderSectionTitle(t.p2s5.heading)}
            <table className="w-full border-collapse text-[9.5px] mt-0.5 table-fixed">
              <thead>
                <tr className="bg-[#222222] text-white font-bold text-left">
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[23%]">{t.s8.colRole}</th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[26%]">{t.s8.colName}</th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[30%]">
                    {t.s8.colSignature}
                  </th>
                  <th className="border border-[#BDBDBD] px-2 py-1 w-[21%]">{t.s8.colDate}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-white h-9">
                  <td className="border border-[#BDBDBD] px-2 py-1 font-bold">
                    {t.p2s5.rowStorekeeper}
                  </td>
                  <td className="border border-[#BDBDBD] px-2 py-1">
                    {val(data.storekeeperName)}
                  </td>
                  <td className="border border-[#BDBDBD] px-2 py-1" />
                  <td className="border border-[#BDBDBD] px-2 py-1 text-center font-mono">
                    ____ / ____ / ____
                  </td>
                </tr>
                <tr className="bg-white h-9">
                  <td className="border border-[#BDBDBD] px-2 py-1 font-bold">
                    {t.p2s5.rowWarehouseManager}
                  </td>
                  <td className="border border-[#BDBDBD] px-2 py-1" />
                  <td className="border border-[#BDBDBD] px-2 py-1" />
                  <td className="border border-[#BDBDBD] px-2 py-1 text-center font-mono">
                    ____ / ____ / ____
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Footer */}
          <div className="mt-3 text-[9.5px] italic text-[#444444]">{t.footer}</div>
        </div>
      )}
    </>
  );
};

export const DamageReportModal: React.FC<DamageReportModalProps> = ({
  isOpen,
  onClose,
  initialEquipment = null,
  equipamentos = [],
  requisitantes = [],
  activeWarehouseContext,
  currentUserName,
  initialLanguage = 'pt',
}) => {
  const { t } = useLanguage();
  const [lang, setLang] = useState<DamageReportLanguage>(initialLanguage);
  const [form, setForm] = useState<DamageReportFormData>(() =>
    buildInitialDamageReportData({
      equipment: initialEquipment,
      warehouseContext: activeWarehouseContext,
      storekeeperName: currentUserName,
    })
  );
  const [blankMode, setBlankMode] = useState(false);
  const [previewSheet, setPreviewSheet] = useState<'both' | '1' | '2'>('both');
  const [showItemSection, setShowItemSection] = useState(true);
  const [showCircumstances, setShowCircumstances] = useState(false);
  const [equipmentQuery, setEquipmentQuery] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [hasManualReportNo, setHasManualReportNo] = useState(false);
  const [nextAvailableCode, setNextAvailableCode] = useState<string | null>(null);

  // Ao abrir o formulário, preencher automaticamente Data, Hora atuais e Nº do Relatório (Data + contador sequencial)
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    setLang(initialLanguage);
    setBlankMode(false);
    setValidationError(null);
    setActionNotice(null);
    setNextAvailableCode(null);
    setHasManualReportNo(false);
    setEquipmentQuery('');

    const initialData = buildInitialDamageReportData({
      equipment: initialEquipment,
      warehouseContext: activeWarehouseContext,
      storekeeperName: currentUserName,
    });
    setForm(initialData);
    setShowItemSection(Boolean(initialEquipment));
    setShowCircumstances(Boolean(initialEquipment));

    // Sincronizar o próximo número sequencial da data atual com o servidor (evita duplicações entre sessões)
    syncNextDamageReportSeqFromServer(initialData.dateIso).then((synced) => {
      if (cancelled || !synced) return;
      setForm((prev) => {
        if (prev.dateIso !== initialData.dateIso) return prev;
        return {
          ...prev,
          reportNumberSeq: synced.seqCode,
          reportYearShort: synced.yearShort,
        };
      });
    });

    return () => {
      cancelled = true;
    };
  }, [isOpen, initialEquipment, activeWarehouseContext, currentUserName, initialLanguage]);

  const filteredEquipamentos = useMemo(() => {
    const q = equipmentQuery.trim().toLowerCase();
    if (!q) return equipamentos.slice(0, 25);
    return equipamentos
      .filter((eq) => {
        const hay = [
          eq['Fleet Nº'],
          eq['Asset Nº'],
          eq['Serial-Nº'],
          eq['Plate-Nº'],
          eq['TYPE EQUIPMENT'],
          eq['Type Discription'],
          eq.Brand,
          eq.Model,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 25);
  }, [equipamentos, equipmentQuery]);

  const uniqueRequisitanteNames = useMemo(() => {
    const names = new Set<string>();
    for (const r of requisitantes || []) {
      const n = String((r as any).NOME || (r as any).nome || (r as any).name || '').trim();
      if (n) names.add(n);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [requisitantes]);

  if (!isOpen) return null;

  const updateField = <K extends keyof DamageReportFormData>(
    key: K,
    value: DamageReportFormData[K]
  ) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (validationError) setValidationError(null);
  };

  const applyEquipmentSelection = (eq: EquipamentoRecord) => {
    const internalCode = String(eq['Asset Nº'] || eq['Fleet Nº'] || eq.ITEM || '').trim();
    const itemDescription = [
      String(eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '').trim(),
      eq.CAPACITY ? `(${String(eq.CAPACITY).trim()})` : '',
    ]
      .filter(Boolean)
      .join(' ');
    const brandModel = [String(eq.Brand || '').trim(), String(eq.Model || '').trim()]
      .filter(Boolean)
      .join(' / ');
    const serialNo = String(eq['Serial-Nº'] || '').trim();
    const acquisitionDate = String(
      eq['MANUFACTURE YEAR'] || eq.Year || eq['MOB DATE'] || ''
    ).trim();
    const vehicleMachine = [String(eq['Fleet Nº'] || '').trim(), String(eq['Plate-Nº'] || '').trim()]
      .filter(Boolean)
      .join(' / ');
    const exactLocation = [eq.PROJECT, eq.LOCATION].filter(Boolean).join(' - ');

    setForm((prev) => ({
      ...prev,
      internalCode,
      itemDescription,
      brandModel,
      serialNo,
      itemType: 'equipment',
      quantityDamaged: prev.quantityDamaged || '1',
      acquisitionDate,
      vehicleMachine,
      exactLocation: exactLocation || prev.exactLocation,
    }));
    setEquipmentQuery('');
    setShowItemSection(true);
  };

  const handleDateChange = (newDateIso: string) => {
    updateField('dateIso', newDateIso);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(newDateIso)) return;

    const newYearFull = newDateIso.slice(0, 4);
    const newYearShort = newDateIso.slice(2, 4);
    const prevYearShort = form.reportYearShort;

    if (!hasManualReportNo && newYearShort !== prevYearShort) {
      const localNext = peekNextDamageReportSeq(newYearFull);
      setForm((prev) => ({
        ...prev,
        dateIso: newDateIso,
        reportNumberSeq: localNext,
        reportYearShort: newYearShort,
      }));
      syncNextDamageReportSeqFromServer(newYearFull).then((synced) => {
        if (!synced) return;
        setForm((prev) => {
          if (prev.reportYearShort !== synced.yearShort) return prev;
          return {
            ...prev,
            reportNumberSeq: synced.seqCode,
            reportYearShort: synced.yearShort,
          };
        });
      });
    } else {
      setForm((prev) => ({ ...prev, dateIso: newDateIso, reportYearShort: newYearShort }));
    }
  };

  const handleResetNowAndNextSeq = async () => {
    const now = getNowMaputoParts();
    const localNext = peekNextDamageReportSeq(now.yearFull);
    setHasManualReportNo(false);
    setNextAvailableCode(null);
    setForm((prev) => ({
      ...prev,
      reportNumberSeq: localNext,
      reportYearShort: now.yearShort,
      dateIso: now.dateIso,
      timeStr: now.timeStr,
    }));
    setValidationError(null);
    setActionNotice(null);

    const synced = await syncNextDamageReportSeqFromServer(now.yearFull);
    if (synced) {
      setForm((prev) => ({
        ...prev,
        reportNumberSeq: synced.seqCode,
        reportYearShort: synced.yearShort,
      }));
    }
  };

  const validateBeforeOutput = (): boolean => {
    if (blankMode) return true;
    const missing: string[] = [];
    if (!form.reportNumberSeq.trim() || !form.reportYearShort.trim()) {
      missing.push(lang === 'pt' ? 'Nº do Relatório (RD-8900-___ / 20___)' : 'Report No.');
    }
    if (!form.dateIso.trim()) {
      missing.push(lang === 'pt' ? 'Data' : 'Date');
    }
    if (!form.timeStr.trim()) {
      missing.push(lang === 'pt' ? 'Hora' : 'Time');
    }
    if (!form.warehouseWorkshop.trim()) {
      missing.push(lang === 'pt' ? 'Armazém / Oficina' : 'Warehouse / Workshop');
    }
    if (!form.employeeName.trim()) {
      missing.push(
        lang === 'pt'
          ? '1. Identificação — Nome completo do colaborador'
          : '1. Employee Identification — Full name'
      );
    }
    if (missing.length > 0) {
      setValidationError(
        lang === 'pt'
          ? `Preencha antes de imprimir: ${missing.join(' · ')}.`
          : `Please complete before printing: ${missing.join(' · ')}.`
      );
      return false;
    }
    return true;
  };

  const commitCurrentCounter = () => {
    if (blankMode) return;
    const targetYear = form.reportYearShort.length === 2 ? `20${form.reportYearShort}` : form.dateIso;
    commitDamageReportSeq(form.reportNumberSeq, targetYear);
    const localNextAfter = peekNextDamageReportSeq(targetYear);
    setNextAvailableCode(formatReportNoDisplay(localNextAfter, form.reportYearShort, false));
    void commitDamageReportSeqToServer(targetYear, form.reportNumberSeq).then((res) => {
      if (res?.nextSeqCode) {
        setNextAvailableCode(formatReportNoDisplay(res.nextSeqCode, form.reportYearShort, false));
      }
    });
  };

  const handlePrint = () => {
    if (!validateBeforeOutput()) return;
    const printedRef = formatReportNoDisplay(
      form.reportNumberSeq,
      form.reportYearShort,
      blankMode
    );
    commitCurrentCounter();
    setActionNotice(
      lang === 'pt'
        ? `Relatório ${printedRef} enviado para impressão (Folha 1 e Folha 2).`
        : `Report ${printedRef} sent to print (Sheet 1 and Sheet 2).`
    );
    // Allow React state update before browser print dialog
    setTimeout(() => {
      window.print();
    }, 60);
  };

  const handleDownloadPdf = () => {
    if (!validateBeforeOutput()) return;
    const printedRef = formatReportNoDisplay(
      form.reportNumberSeq,
      form.reportYearShort,
      blankMode
    );
    commitCurrentCounter();
    generateDamageReportPdf(form, lang, blankMode);
    setActionNotice(
      lang === 'pt'
        ? `PDF gerado (${printedRef} — Versão Português).`
        : `PDF generated (${printedRef} — English Version).`
    );
  };

  const roleOptions: Array<{ key: EmployeeRoleKey; pt: string; en: string }> = [
    { key: 'mechanic', pt: 'Mecânico', en: 'Mechanic' },
    { key: 'electro_mechanic', pt: 'Eletro-Mecânico', en: 'Electro-Mechanic' },
    { key: 'metalworker', pt: 'Serralheiro', en: 'Metalworker' },
    { key: 'helper', pt: 'Ajudante', en: 'Helper' },
    { key: 'other', pt: 'Outro', en: 'Other' },
  ];

  const itemTypeOptions: Array<{ key: DamagedItemTypeKey; pt: string; en: string }> = [
    { key: 'equipment', pt: 'Equipamento', en: 'Equipment' },
    { key: 'part_component', pt: 'Peça / Componente', en: 'Part / Component' },
    { key: 'hand_tool', pt: 'Ferramenta manual', en: 'Hand tool' },
    { key: 'power_tool', pt: 'Ferramenta eléctrica', en: 'Power tool' },
    { key: 'measuring_instrument', pt: 'Instr. medição', en: 'Measuring instr.' },
  ];

  const conditionOptions: Array<{ key: ConditionBeforeUseKey; pt: string; en: string }> = [
    { key: 'new', pt: 'Novo', en: 'New' },
    { key: 'good', pt: 'Bom', en: 'Good' },
    { key: 'fair', pt: 'Regular', en: 'Fair' },
    { key: 'already_worn', pt: 'Já desgastado', en: 'Already worn' },
  ];

  const printPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <div id="renco-damage-report-print-portal" className="hidden print:block">
            <PrintableDamageReportSheets
              data={form}
              lang={lang}
              blankMode={blankMode}
              activeSheetFilter="both"
            />
          </div>,
          document.body
        )
      : null;

  return (
    <>
      <style>{`
        @media print {
          @page {
            size: A4 portrait;
            margin: 0;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
            -webkit-print-color-adjust: exact !important;
            print-color-adjust: exact !important;
          }
          #root {
            display: none !important;
          }
          #renco-damage-report-print-portal {
            display: block !important;
            position: static !important;
            width: 210mm !important;
            margin: 0 !important;
            padding: 0 !important;
            background: #ffffff !important;
          }
          #renco-damage-report-print-portal .damage-report-page {
            box-shadow: none !important;
            margin: 0 !important;
            width: 210mm !important;
            min-height: 296mm !important;
            max-height: 297mm !important;
            overflow: hidden !important;
          }
        }
      `}</style>

      {printPortal}

      <div
        className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-950/75 backdrop-blur-xs print:hidden"
        onClick={onClose}
      >
        <div
          className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200 dark:border-slate-800 w-full max-w-[1380px] h-[94vh] flex flex-col overflow-hidden shadow-2xl"
          onClick={(e) => e.stopPropagation()}
        >
          {/* Top Action Bar */}
          <div className="px-4 py-3 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[#EB5A0C]/20 border border-[#EB5A0C]/40 text-[#FF7833] flex items-center justify-center shrink-0">
                <FileText className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-black tracking-tight text-white truncate">
                  {lang === 'pt'
                    ? t('modals.damageReportTitlePt')
                    : 'Tool / Equipment / Part Damage Report'}
                </h2>
                <p className="text-[11px] text-slate-400 truncate">
                  {lang === 'pt'
                    ? t('modals.damageSheetsHint')
                    : 'Sheet 1 (Employee) + Sheet 2 (Storekeeper) · Complete exact details before printing'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {/* Language Switcher PT / EN */}
              <div className="flex items-center p-0.5 rounded-xl bg-slate-800 border border-slate-700">
                <button
                  type="button"
                  onClick={() => setLang('pt')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    lang === 'pt'
                      ? 'bg-[#EB5A0C] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Português (PT)
                </button>
                <button
                  type="button"
                  onClick={() => setLang('en')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0 ${
                    lang === 'en'
                      ? 'bg-[#EB5A0C] text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  English (EN)
                </button>
              </div>

              {/* Original Blank PDF Link */}
              <a
                href={ORIGINAL_TEMPLATE_PATHS[lang]}
                download={
                  lang === 'pt'
                    ? 'Relatorio_Dano_RENCO_Original_PT.pdf'
                    : 'Damage_Report_RENCO_Original_EN.pdf'
                }
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold inline-flex items-center gap-1.5 transition whitespace-nowrap shrink-0"
                title={
                  lang === 'pt'
                    ? t('modals.downloadBlankPdf')
                    : 'Download original blank PDF template'
                }
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{lang === 'pt' ? t('modals.originalPdf') : 'Original PDF'}</span>
              </a>

              {/* Download Filled PDF */}
              <button
                type="button"
                onClick={handleDownloadPdf}
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-white text-xs font-bold inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5 text-orange-400" />
                <span>{lang === 'pt' ? t('modals.downloadPdf') : 'Download PDF'}</span>
              </button>

              {/* Primary CTA: Print */}
              <button
                type="button"
                onClick={handlePrint}
                className="px-4 py-1.5 rounded-xl bg-[#EB5A0C] hover:bg-[#d64e08] text-white text-xs font-black inline-flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap shrink-0"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>{lang === 'pt' ? t('modals.print2Sheets') : 'Print (2 Sheets)'}</span>
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition cursor-pointer shrink-0"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Main Split Workspace: Left = Pre-Print Form | Right = Live 2-Page A4 Preview */}
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 overflow-hidden">
            {/* LEFT COLUMN: Pre-Print Form */}
            <div className="lg:col-span-4 xl:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 overflow-y-auto p-4 space-y-4 bg-slate-50/70 dark:bg-slate-950/40">
              {/* Validation Error / Success Notice */}
              {validationError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" />
                  <span className="font-semibold">{validationError}</span>
                </div>
              )}

              {actionNotice && !validationError && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs space-y-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                    <span className="font-semibold">{actionNotice}</span>
                  </div>
                  {nextAvailableCode && !blankMode && (
                    <button
                      type="button"
                      onClick={() => void handleResetNowAndNextSeq()}
                      className="w-full px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer transition"
                    >
                      <RefreshCw className="w-3 h-3" />
                      <span>
                        {lang === 'pt'
                          ? `Preparar próximo relatório (${nextAvailableCode})`
                          : `Prepare next report (${nextAvailableCode})`}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Mode toggle: Filled vs Blank manual */}
              <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={blankMode}
                    onChange={(e) => {
                      setBlankMode(e.target.checked);
                      setValidationError(null);
                    }}
                    className="rounded border-slate-300 text-[#EB5A0C] focus:ring-[#EB5A0C]"
                  />
                  <span>
                    {lang === 'pt'
                      ? t('modals.printBlankManual')
                      : 'Print blank form (manual fill)'}
                  </span>
                </label>

                <button
                  type="button"
                  onClick={() => void handleResetNowAndNextSeq()}
                  className="text-[11px] font-bold text-[#EB5A0C] hover:underline inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                  title={t('modals.refreshNextSeqTooltip')}
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>{lang === 'pt' ? t('modals.nextNoNow') : 'Next No. / Now'}</span>
                </button>
              </div>

              {/* BLOCK A: Cabeçalho obrigatório a cada impressão */}
              <div className={`space-y-3 ${blankMode ? 'opacity-45 pointer-events-none' : ''}`}>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-black text-slate-900 dark:text-white tracking-tight">
                    {lang === 'pt'
                      ? t('modals.reportHeaderPerPrint')
                      : 'Report Header (required per print)'}
                  </h3>
                  <span className="text-[11px] font-mono font-bold text-[#EB5A0C] tabular-nums">
                    {formatReportNoDisplay(form.reportNumberSeq, form.reportYearShort, false)}
                  </span>
                </div>

                {/* Nº do Relatório: RD-8900-001 / 2026 (RD-8900 fixo + sequência automática) */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                      {lang === 'pt' ? t('modals.reportNoReq') : 'Report No. *'}
                    </label>
                    <span className="text-[10px] text-slate-400">
                      {lang === 'pt' ? t('modals.rd8900AutoSeq') : 'Fixed RD-8900 · Auto seq.'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="px-2.5 py-2 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-xs font-mono font-bold text-slate-800 dark:text-slate-100 shrink-0 select-none">
                      RD-8900-
                    </span>
                    <input
                      type="text"
                      value={form.reportNumberSeq}
                      onChange={(e) => {
                        setHasManualReportNo(true);
                        updateField('reportNumberSeq', e.target.value.replace(/\D/g, '').slice(0, 6));
                      }}
                      placeholder="001"
                      maxLength={6}
                      className="w-20 px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold tabular-nums text-center text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                    />
                    <span className="px-2 py-2 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-xs font-mono font-bold text-slate-700 dark:text-slate-200 shrink-0 select-none">
                      / 20
                    </span>
                    <input
                      type="text"
                      value={form.reportYearShort}
                      onChange={(e) => {
                        setHasManualReportNo(true);
                        updateField('reportYearShort', e.target.value.replace(/\D/g, '').slice(0, 2));
                      }}
                      placeholder="26"
                      maxLength={2}
                      className="w-14 px-2 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono font-bold tabular-nums text-center text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                    />
                  </div>
                </div>

                {/* Data + Hora */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                      {lang === 'pt' ? t('modals.dateReq') : 'Date *'}
                    </label>
                    <input
                      type="date"
                      value={form.dateIso}
                      onChange={(e) => handleDateChange(e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
                        {lang === 'pt' ? t('modals.timeReq') : 'Time *'}
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          const now = getNowMaputoParts();
                          updateField('timeStr', now.timeStr);
                        }}
                        className="text-[10px] font-bold text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        <Clock className="w-2.5 h-2.5" />
                        <span>{lang === 'pt' ? 'Agora' : 'Now'}</span>
                      </button>
                    </div>
                    <input
                      type="time"
                      value={form.timeStr}
                      onChange={(e) => updateField('timeStr', e.target.value)}
                      className="w-full px-2.5 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                    />
                  </div>
                </div>

                {/* Armazém / Oficina */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'pt' ? t('modals.whWorkshopReq') : 'Warehouse / Workshop *'}
                  </label>
                  <input
                    type="text"
                    value={form.warehouseWorkshop}
                    onChange={(e) => updateField('warehouseWorkshop', e.target.value)}
                    placeholder={
                      lang === 'pt' ? t('b5.phPembaWorkshop') : 'e.g. Pemba Warehouse / Workshop'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5 mt-1.5">
                    {[
                      'Armazém / Oficina Pemba',
                      'Armazém / Oficina Afungi',
                      'Armazém / Oficina Maputo',
                      'Oficina Mecânica',
                    ].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => updateField('warehouseWorkshop', preset)}
                        className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
                          form.warehouseWorkshop === preset
                            ? 'bg-[#EB5A0C] text-white border-[#EB5A0C]'
                            : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {preset.replace('Armazém / Oficina ', '')}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Armazenista (Sheet 2) */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'pt' ? t('modals.storekeeperSheet2') : 'Storekeeper (Sheet 2)'}
                  </label>
                  <input
                    type="text"
                    value={form.storekeeperName}
                    onChange={(e) => updateField('storekeeperName', e.target.value)}
                    placeholder={
                      lang === 'pt' ? t('modals.storekeeperNamePlaceholder') : 'Responsible storekeeper'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                  />
                </div>
              </div>

              {/* BLOCK B: 1. Identificação do Colaborador */}
              <div
                className={`pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 ${
                  blankMode ? 'opacity-45 pointer-events-none' : ''
                }`}
              >
                <h3 className="text-xs font-black text-slate-900 dark:text-white tracking-tight">
                  {lang === 'pt'
                    ? t('b5.sec1EmpId')
                    : '1. Employee Identification'}
                </h3>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'pt' ? t('modals.fullNameReqLower') : 'Full name *'}
                  </label>
                  <input
                    type="text"
                    list="renco-damage-report-requisitantes"
                    value={form.employeeName}
                    onChange={(e) => updateField('employeeName', e.target.value)}
                    placeholder={
                      lang === 'pt'
                        ? t('modals.enterEmployeeFullName')
                        : 'Enter exact full name of employee'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                  />
                  <datalist id="renco-damage-report-requisitantes">
                    {uniqueRequisitanteNames.map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'pt' ? t('modals.roleJobTitle') : 'Job title / Role'}
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {roleOptions.map((opt) => (
                      <button
                        key={opt.key}
                        type="button"
                        onClick={() =>
                          updateField(
                            'employeeRole',
                            form.employeeRole === opt.key ? '' : opt.key
                          )
                        }
                        className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                          form.employeeRole === opt.key
                            ? 'bg-[#EB5A0C] text-white border-[#EB5A0C]'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:border-slate-400'
                        }`}
                      >
                        {lang === 'pt' ? opt.pt : opt.en}
                      </button>
                    ))}
                  </div>
                  {form.employeeRole === 'other' && (
                    <input
                      type="text"
                      value={form.employeeRoleOther}
                      onChange={(e) => updateField('employeeRoleOther', e.target.value)}
                      placeholder={lang === 'pt' ? t('modals.specifyRoleDots') : 'Specify role...'}
                      className="mt-2 w-full px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                    />
                  )}
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    {lang === 'pt' ? t('modals.directSupervisor') : 'Direct manager / Supervisor'}
                  </label>
                  <input
                    type="text"
                    value={form.supervisorName}
                    onChange={(e) => updateField('supervisorName', e.target.value)}
                    placeholder={
                      lang === 'pt' ? t('modals.supervisorNamePlaceholder') : 'Supervisor full name'
                    }
                    className="w-full px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                  />
                </div>
              </div>

              {/* BLOCK C: 2. Identificação do Item / Equipamento Danificado */}
              <div
                className={`pt-3 border-t border-slate-200 dark:border-slate-800 space-y-3 ${
                  blankMode ? 'opacity-45 pointer-events-none' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => setShowItemSection((s) => !s)}
                  className="w-full flex items-center justify-between text-xs font-black text-slate-900 dark:text-white cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <Wrench className="w-3.5 h-3.5 text-[#EB5A0C]" />
                    <span>
                      {lang === 'pt'
                        ? t('b5.sec2DamagedOpt')
                        : '2. Damaged Equipment / Part (optional)'}
                    </span>
                  </span>
                  {showItemSection ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {showItemSection && (
                  <div className="space-y-2.5">
                    {/* Quick pick from Equipamentos database */}
                    {equipamentos.length > 0 && (
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400">
                          {lang === 'pt'
                            ? t('modals.loadFleetEquip')
                            : 'Auto-fill from Fleet Equipment list'}
                        </label>
                        <div className="relative">
                          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            value={equipmentQuery}
                            onChange={(e) => setEquipmentQuery(e.target.value)}
                            placeholder={
                              lang === 'pt'
                                ? t('modals.searchFleetAssetPlaceholder')
                                : 'Search Fleet, Asset, Serial, Brand...'
                            }
                            className="w-full pl-8 pr-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:ring-2 focus:ring-[#EB5A0C] outline-none"
                          />
                        </div>
                        {equipmentQuery.trim() && (
                          <div className="max-h-36 overflow-y-auto rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 divide-y divide-slate-100 dark:divide-slate-800">
                            {filteredEquipamentos.length === 0 ? (
                              <div className="p-2 text-[11px] text-slate-400 text-center">
                                {lang === 'pt'
                                  ? t('modals.noEquipmentFound')
                                  : 'No matching equipment'}
                              </div>
                            ) : (
                              filteredEquipamentos.map((eq, idx) => (
                                <button
                                  key={`${eq['Asset Nº'] || eq['Fleet Nº'] || idx}`}
                                  type="button"
                                  onClick={() => applyEquipmentSelection(eq)}
                                  className="w-full text-left px-2.5 py-1.5 hover:bg-orange-50 dark:hover:bg-slate-800 text-[11px] cursor-pointer transition"
                                >
                                  <div className="font-bold text-slate-900 dark:text-white font-mono">
                                    {eq['Fleet Nº'] || '—'}{' '}
                                    {eq['Asset Nº'] ? `· ${eq['Asset Nº']}` : ''}
                                  </div>
                                  <div className="text-slate-500 dark:text-slate-400 truncate">
                                    {eq['TYPE EQUIPMENT'] || eq['Type Discription'] || '—'} ·{' '}
                                    {[eq.Brand, eq.Model].filter(Boolean).join(' ')}
                                  </div>
                                </button>
                              ))
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.internalInvCode') : 'Internal / Inv. Code'}
                        </label>
                        <input
                          type="text"
                          value={form.internalCode}
                          onChange={(e) => updateField('internalCode', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.serialNoLower') : 'Serial No.'}
                        </label>
                        <input
                          type="text"
                          value={form.serialNo}
                          onChange={(e) => updateField('serialNo', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        {lang === 'pt' ? t('modals.itemDescPlaceholder') : 'Item description'}
                      </label>
                      <input
                        type="text"
                        value={form.itemDescription}
                        onChange={(e) => updateField('itemDescription', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.brandSlashModel') : 'Brand / Model'}
                        </label>
                        <input
                          type="text"
                          value={form.brandModel}
                          onChange={(e) => updateField('brandModel', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.qtyDamaged') : 'Qty. damaged'}
                        </label>
                        <input
                          type="text"
                          value={form.quantityDamaged}
                          onChange={(e) => updateField('quantityDamaged', e.target.value)}
                          placeholder="1"
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-1">
                        {lang === 'pt' ? t('movements.type') : 'Type'}
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {itemTypeOptions.map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() =>
                              updateField('itemType', form.itemType === opt.key ? '' : opt.key)
                            }
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
                              form.itemType === opt.key
                                ? 'bg-[#EB5A0C] text-white border-[#EB5A0C]'
                                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {lang === 'pt' ? opt.pt : opt.en}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.acqDateApprox') : 'Acquisition date'}
                        </label>
                        <input
                          type="text"
                          value={form.acquisitionDate}
                          onChange={(e) => updateField('acquisitionDate', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs tabular-nums text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.conditionBeforeUse') : 'Condition before use'}
                        </label>
                        <select
                          value={form.conditionBeforeUse}
                          onChange={(e) =>
                            updateField(
                              'conditionBeforeUse',
                              e.target.value as ConditionBeforeUseKey
                            )
                          }
                          className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-[#EB5A0C]"
                        >
                          <option value="">—</option>
                          {conditionOptions.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {lang === 'pt' ? opt.pt : opt.en}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* BLOCK D: 3. Circunstâncias (collapsible) */}
              <div
                className={`pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 ${
                  blankMode ? 'opacity-45 pointer-events-none' : ''
                }`}
              >
                <button
                  type="button"
                  onClick={() => setShowCircumstances((s) => !s)}
                  className="w-full flex items-center justify-between text-xs font-black text-slate-900 dark:text-white cursor-pointer"
                >
                  <span>
                    {lang === 'pt'
                      ? t('b5.sec3CircumstancesOpt')
                      : '3. Circumstances / Vehicle / WO (optional)'}
                  </span>
                  {showCircumstances ? (
                    <ChevronUp className="w-4 h-4 text-slate-400" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-slate-400" />
                  )}
                </button>

                {showCircumstances && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.damageDate') : 'Damage date'}
                        </label>
                        <input
                          type="date"
                          value={form.damageDateIso}
                          onChange={(e) => updateField('damageDateIso', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.damageTime') : 'Damage time'}
                        </label>
                        <input
                          type="time"
                          value={form.damageTimeStr}
                          onChange={(e) => updateField('damageTimeStr', e.target.value)}
                          className="w-full px-2 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                        {lang === 'pt' ? t('modals.exactLocation') : 'Exact location'}
                      </label>
                      <input
                        type="text"
                        value={form.exactLocation}
                        onChange={(e) => updateField('exactLocation', e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.vehicleMachine') : 'Vehicle / Machine'}
                        </label>
                        <input
                          type="text"
                          value={form.vehicleMachine}
                          onChange={(e) => updateField('vehicleMachine', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-500 mb-0.5">
                          {lang === 'pt' ? t('modals.workOrderLabel') : 'Work Order (WO)'}
                        </label>
                        <input
                          type="text"
                          value={form.workOrderNo}
                          onChange={(e) => updateField('workOrderNo', e.target.value)}
                          className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-white outline-none"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: Live A4 Preview */}
            <div className="lg:col-span-8 xl:col-span-8 bg-slate-200/80 dark:bg-slate-950 overflow-auto flex flex-col">
              {/* Preview Toolbar */}
              <div className="sticky top-0 z-10 px-4 py-2 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-xs border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
                  <span className="font-bold">
                    {lang === 'pt' ? t('modals.a4PreviewOfficial') : 'A4 Live Preview (Official RENCO)'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {lang === 'pt' ? t('modals.ptVersion') : 'English Version'}
                  </span>
                </div>

                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-200/80 dark:bg-slate-800">
                  {(
                    [
                      ['both', lang === 'pt' ? 'Ambas (2)' : 'Both (2)'],
                      ['1', lang === 'pt' ? 'Folha 1' : 'Sheet 1'],
                      ['2', lang === 'pt' ? 'Folha 2' : 'Sheet 2'],
                    ] as const
                  ).map(([valOpt, lbl]) => (
                    <button
                      key={valOpt}
                      type="button"
                      onClick={() => setPreviewSheet(valOpt)}
                      className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition cursor-pointer whitespace-nowrap ${
                        previewSheet === valOpt
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
              </div>

              {/* A4 Sheet Stack */}
              <div className="p-4 sm:p-6 space-y-6 flex-1 overflow-auto">
                <PrintableDamageReportSheets
                  data={form}
                  lang={lang}
                  blankMode={blankMode}
                  activeSheetFilter={previewSheet}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
};
