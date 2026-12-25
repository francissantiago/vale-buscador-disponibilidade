// ==UserScript==
// @name         Vale Trem - Buscador de Disponibilidade por Data
// @namespace    http://tampermonkey.net/
// @version      1.3.0
// @description  Painel dentro do site da Vale para varrer datas disponíveis, horários e assentos livres por classe sem buscar dia por dia.
// @author       Francis Santiago
// @match        https://tremdepassageiros.vale.com/*
// @grant        GM_addStyle
// @grant        unsafeWindow
// @run-at       document-start
// ==/UserScript==

(function () {
  'use strict';

  const pageWin = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
  const API_BASE = 'https://tremdepassageiros.vale.com/api/pv';

  const DEFAULT_TIPO_PASSAGEM = [
    { id: 101, descricao: 'Tarifa Normal' },
    { id: 102, descricao: 'Benefício Idoso (Decreto 9.921)' },
    { id: 103, descricao: 'PCD - Pessoas com Deficiência (Decreto 3691)' },
    { id: 104, descricao: 'Passe exclusivo para acompanhante de PCD' },
    { id: 105, descricao: 'Acompanhante Cadeirante - Tarifa Normal' },
    { id: 106, descricao: 'Benefício Jovem Baixa Renda (Decreto 5.063)' },
    { id: 107, descricao: 'Policial Militar/Bombeiros Fardado' },
    { id: 109, descricao: 'Criança até 5 (cinco) anos no colo' },
  ];

  // Fallback imediato das 30 estações da EFVM para nunca ficar com select vazio
  const DEFAULT_EFVM_STATIONS = [
    { id: 25, nome: 'Aimorés', estado: 'MG', sigla: 'AYEP' },
    { id: 39, nome: 'Antônio Dias', estado: 'MG', sigla: 'ADEP' },
    { id: 19, nome: 'Aricanga', estado: 'ES', sigla: 'AREP' },
    { id: 24, nome: 'Baixo Guandu', estado: 'ES', sigla: 'BGEP' },
    { id: 29, nome: 'Barra do Cuieté', estado: 'MG', sigla: 'BCEP' },
    { id: 44, nome: 'Belo Horizonte', estado: 'MG', sigla: 'BHEP' },
    { id: 21, nome: 'Colatina', estado: 'ES', sigla: 'CLEP' },
    { id: 28, nome: 'Conselheiro Pena', estado: 'MG', sigla: 'CPEP' },
    { id: 40, nome: 'Desembargador Drumond', estado: 'MG', sigla: 'DDEP' },
    { id: 43, nome: 'Dois Irmãos', estado: 'MG', sigla: 'DIEP' },
    { id: 17, nome: 'Flexal', estado: 'ES', sigla: 'FHEP' },
    { id: 35, nome: 'Frederico Sellow', estado: 'MG', sigla: 'FSEP' },
    { id: 18, nome: 'Fundão', estado: 'ES', sigla: 'FNEP' },
    { id: 32, nome: 'Governador Valadares', estado: 'MG', sigla: 'GVEP' },
    { id: 37, nome: 'Intendente Câmara', estado: 'MG', sigla: 'ICEP' },
    { id: 36, nome: 'Ipaba', estado: 'MG', sigla: 'IPEP' },
    { id: 45, nome: 'Itabira', estado: 'MG', sigla: 'ITEP' },
    { id: 22, nome: 'Itapina', estado: 'ES', sigla: 'IAEP' },
    { id: 41, nome: 'João Monlevade', estado: 'MG', sigla: 'JMEP' },
    { id: 27, nome: 'Krenak', estado: 'MG', sigla: 'CNEP' },
    { id: 38, nome: 'Mário Carvalho', estado: 'MG', sigla: 'MREP' },
    { id: 23, nome: 'Mascarenhas', estado: 'ES', sigla: 'MCEP' },
    { id: 33, nome: 'Pedra Corrida', estado: 'MG', sigla: 'PCEP' },
    { id: 16, nome: 'Pedro Nolasco', estado: 'ES', sigla: 'PNEP' },
    { id: 34, nome: 'Periquito', estado: 'MG', sigla: 'PQEP' },
    { id: 20, nome: 'Piraqueaçu', estado: 'ES', sigla: 'PAEP' },
    { id: 26, nome: 'Resplendor', estado: 'MG', sigla: 'RDEP' },
    { id: 42, nome: 'Rio Piracicaba', estado: 'MG', sigla: 'RPEP' },
    { id: 30, nome: 'São Tomé do Rio Doce', estado: 'MG', sigla: 'STEP' },
    { id: 31, nome: 'Tumiritinga', estado: 'MG', sigla: 'TREP' },
  ];

  // Estado em memória (o token nunca é gravado em localStorage/disco)
  const state = {
    token: '',
    tokenSource: '',
    stationsByEf: { 2: [...DEFAULT_EFVM_STATIONS], 1: [] },
    stationsLoadedFromApi: { 2: false, 1: false },
    estradaFerroId: 2, // 2 = EFVM, 1 = EFC
    scanning: false,
    abortCtrl: null,
    results: { ida: [], volta: [] },
    lastQtd: { ida: 1, volta: 1 },
    activeTab: 'ida', // 'ida' | 'volta'
    viewMode: 'calendar', // 'calendar' | 'table'
    selectedDateKey: null,
    expandedTripId: null,
  };

  const uiRefs = {};

  // --- Estilos injetados via GM_addStyle (ignora CSP restritiva da página) ---
  function injectStyles() {
    GM_addStyle(`
      .vb-root, .vb-root *, .vb-root *::before, .vb-root *::after {
        box-sizing: border-box !important;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif !important;
      }
      .vb-hidden {
        display: none !important;
      }
      .vb-fab {
        position: fixed !important;
        right: 22px !important;
        bottom: 22px !important;
        z-index: 2147483640 !important;
        background: #007e7a !important;
        color: #ffffff !important;
        border: none !important;
        border-radius: 999px !important;
        padding: 12px 20px !important;
        font-weight: 600 !important;
        font-size: 14px !important;
        line-height: 1 !important;
        cursor: pointer !important;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28) !important;
        display: inline-flex !important;
        align-items: center !important;
        gap: 8px !important;
        transition: transform 0.15s ease, background 0.15s ease !important;
      }
      .vb-fab:hover {
        background: #006663 !important;
        transform: translateY(-2px) !important;
      }
      .vb-backdrop {
        position: fixed !important;
        inset: 0 !important;
        z-index: 2147483645 !important;
        background: rgba(15, 23, 42, 0.55) !important;
        display: none !important;
        align-items: center !important;
        justify-content: center !important;
        padding: 18px !important;
      }
      .vb-backdrop.vb-open {
        display: flex !important;
      }
      .vb-modal {
        background: #ffffff !important;
        color: #1f2937 !important;
        width: min(1080px, 100%) !important;
        max-height: 92vh !important;
        border-radius: 14px !important;
        box-shadow: 0 24px 64px rgba(0, 0, 0, 0.35) !important;
        display: flex !important;
        flex-direction: column !important;
        overflow: hidden !important;
        font-size: 13px !important;
        line-height: 1.4 !important;
        text-align: left !important;
      }
      .vb-header {
        background: #007e7a !important;
        color: #ffffff !important;
        padding: 14px 18px !important;
        display: flex !important;
        align-items: center !important;
        justify-content: space-between !important;
        flex-shrink: 0 !important;
      }
      .vb-header h2 {
        margin: 0 !important;
        font-size: 16px !important;
        font-weight: 700 !important;
        color: #ffffff !important;
      }
      .vb-sub {
        font-size: 11px !important;
        color: rgba(255, 255, 255, 0.9) !important;
        margin-top: 2px !important;
      }
      .vb-close-btn {
        background: rgba(255, 255, 255, 0.18) !important;
        border: none !important;
        color: #ffffff !important;
        width: 32px !important;
        height: 32px !important;
        border-radius: 8px !important;
        cursor: pointer !important;
        font-size: 20px !important;
        line-height: 1 !important;
        display: inline-flex !important;
        align-items: center !important;
        justify-content: center !important;
      }
      .vb-close-btn:hover {
        background: rgba(255, 255, 255, 0.32) !important;
      }
      .vb-body {
        padding: 14px 18px 18px !important;
        overflow-y: auto !important;
        display: flex !important;
        flex-direction: column !important;
        gap: 12px !important;
      }
      .vb-token-row {
        display: grid !important;
        grid-template-columns: 1fr auto !important;
        gap: 8px !important;
        align-items: center !important;
        background: #f8fafc !important;
        border: 1px solid #e2e8f0 !important;
        padding: 8px 10px !important;
        border-radius: 8px !important;
      }
      .vb-token-row input {
        width: 100% !important;
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
        padding: 6px 8px !important;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace !important;
        font-size: 11px !important;
        background: #ffffff !important;
        color: #0f172a !important;
        margin: 0 !important;
      }
      .vb-token-badge {
        font-size: 11px !important;
        font-weight: 600 !important;
        padding: 5px 10px !important;
        border-radius: 999px !important;
        white-space: nowrap !important;
      }
      .vb-token-badge.vb-ok { background: #dcfce7 !important; color: #166534 !important; }
      .vb-token-badge.vb-warn { background: #fef3c7 !important; color: #92400e !important; }
      .vb-token-badge.vb-bad { background: #fee2e2 !important; color: #991b1b !important; }
      .vb-filters {
        display: grid !important;
        grid-template-columns: repeat(4, minmax(0, 1fr)) !important;
        gap: 10px 12px !important;
        align-items: end !important;
      }
      .vb-field {
        display: flex !important;
        flex-direction: column !important;
        gap: 4px !important;
        min-width: 0 !important;
      }
      .vb-field label {
        font-size: 11px !important;
        font-weight: 600 !important;
        color: #475569 !important;
        margin: 0 !important;
      }
      .vb-field select,
      .vb-field input[type="date"],
      .vb-field input[type="number"] {
        width: 100% !important;
        height: 34px !important;
        border: 1px solid #cbd5e1 !important;
        border-radius: 6px !important;
        padding: 4px 8px !important;
        font-size: 12px !important;
        background: #ffffff !important;
        color: #0f172a !important;
        margin: 0 !important;
      }
      .vb-field input[type="number"]:disabled,
      .vb-field select:disabled {
        background: #f1f5f9 !important;
        color: #94a3b8 !important;
        cursor: not-allowed !important;
      }
      .vb-station-pair {
        grid-column: span 2 !important;
        display: grid !important;
        grid-template-columns: 1fr auto 1fr !important;
        gap: 6px !important;
        align-items: end !important;
      }
      .vb-swap-btn {
        border: 1px solid #cbd5e1 !important;
        background: #f1f5f9 !important;
        color: #0f172a !important;
        border-radius: 6px !important;
        height: 34px !important;
        padding: 0 10px !important;
        cursor: pointer !important;
        font-size: 14px !important;
        line-height: 1 !important;
      }
      .vb-swap-btn:hover { background: #e2e8f0 !important; }
      .vb-checks-row {
        display: flex !important;
        flex-wrap: wrap !important;
        gap: 12px !important;
        align-items: center !important;
        justify-content: space-between !important;
      }
      .vb-checks {
        display: flex !important;
        flex-wrap: wrap !important;
        gap: 14px !important;
        align-items: center !important;
      }
      .vb-checks label {
        display: inline-flex !important;
        align-items: center !important;
        gap: 6px !important;
        font-size: 12px !important;
        color: #334155 !important;
        cursor: pointer !important;
        margin: 0 !important;
      }
      .vb-checks input[type="checkbox"] {
        width: 15px !important;
        height: 15px !important;
        margin: 0 !important;
        accent-color: #007e7a !important;
      }
      .vb-actions {
        display: flex !important;
        gap: 8px !important;
        align-items: center !important;
      }
      .vb-btn {
        border: none !important;
        border-radius: 7px !important;
        padding: 8px 14px !important;
        font-weight: 600 !important;
        font-size: 12px !important;
        cursor: pointer !important;
        line-height: 1.2 !important;
      }
      .vb-btn-primary { background: #007e7a !important; color: #ffffff !important; }
      .vb-btn-primary:hover { background: #006663 !important; }
      .vb-btn-primary:disabled { background: #94a3b8 !important; cursor: not-allowed !important; }
      .vb-btn-danger { background: #dc2626 !important; color: #ffffff !important; }
      .vb-btn-danger:hover { background: #b91c1c !important; }
      .vb-btn-ghost {
        background: #f1f5f9 !important;
        color: #334155 !important;
        border: 1px solid #cbd5e1 !important;
      }
      .vb-btn-ghost:hover { background: #e2e8f0 !important; }
      .vb-progress-wrap {
        display: none !important;
        flex-direction: column !important;
        gap: 4px !important;
      }
      .vb-progress-wrap.vb-visible {
        display: flex !important;
      }
      .vb-progress {
        width: 100% !important;
        height: 10px !important;
        border-radius: 999px !important;
        accent-color: #007e7a !important;
      }
      .vb-status-line {
        font-size: 12px !important;
        color: #475569 !important;
        min-height: 16px !important;
      }
      .vb-status-line.vb-error {
        color: #b91c1c !important;
        font-weight: 600 !important;
      }
      .vb-toolbar {
        display: flex !important;
        flex-wrap: wrap !important;
        justify-content: space-between !important;
        align-items: center !important;
        gap: 8px !important;
        border-top: 1px solid #e2e8f0 !important;
        padding-top: 10px !important;
      }
      .vb-tabs {
        display: flex !important;
        gap: 6px !important;
      }
      .vb-tab {
        border: 1px solid #cbd5e1 !important;
        background: #f8fafc !important;
        padding: 5px 14px !important;
        border-radius: 999px !important;
        font-size: 12px !important;
        font-weight: 600 !important;
        cursor: pointer !important;
        color: #334155 !important;
      }
      .vb-tab.vb-active {
        background: #007e7a !important;
        color: #ffffff !important;
        border-color: #007e7a !important;
      }
      .vb-legend {
        display: flex !important;
        gap: 12px !important;
        font-size: 11px !important;
        color: #475569 !important;
        align-items: center !important;
      }
      .vb-dot {
        width: 10px !important;
        height: 10px !important;
        border-radius: 3px !important;
        display: inline-block !important;
        margin-right: 4px !important;
        vertical-align: middle !important;
      }
      .vb-dot.vb-good { background: #16a34a !important; }
      .vb-dot.vb-low { background: #eab308 !important; }
      .vb-dot.vb-soldout { background: #cbd5e1 !important; }
      .vb-dot.vb-cls-ex { background: #2563eb !important; }
      .vb-dot.vb-cls-ec { background: #16a34a !important; }
      .vb-dot.vb-cls-cd { background: #9333ea !important; }
      .vb-class-filter-row {
        display: flex !important;
        flex-wrap: wrap !important;
        align-items: center !important;
        gap: 8px !important;
        padding: 6px 10px !important;
        background: #f8fafc !important;
        border: 1px solid #e2e8f0 !important;
        border-radius: 8px !important;
      }
      .vb-class-filter-label {
        font-size: 11px !important;
        font-weight: 700 !important;
        color: #475569 !important;
        margin-right: 2px !important;
      }
      .vb-class-toggle {
        display: inline-flex !important;
        align-items: center !important;
        gap: 5px !important;
        padding: 3px 9px !important;
        border-radius: 999px !important;
        border: 1px solid #cbd5e1 !important;
        background: #ffffff !important;
        font-size: 11px !important;
        font-weight: 600 !important;
        cursor: pointer !important;
        color: #334155 !important;
        margin: 0 !important;
      }
      .vb-class-toggle input[type="checkbox"] {
        width: 13px !important;
        height: 13px !important;
        margin: 0 !important;
        accent-color: #007e7a !important;
      }
      .vb-cls-badges {
        display: flex !important;
        flex-wrap: wrap !important;
        gap: 3px !important;
        margin-top: 3px !important;
      }
      .vb-cls-badge {
        display: inline-flex !important;
        align-items: center !important;
        gap: 2px !important;
        padding: 1px 5px !important;
        border-radius: 4px !important;
        font-size: 10px !important;
        font-weight: 700 !important;
        line-height: 1.3 !important;
      }
      .vb-cls-badge.vb-cls-ex { background: #dbeafe !important; color: #1e40af !important; }
      .vb-cls-badge.vb-cls-ec { background: #dcfce7 !important; color: #166534 !important; }
      .vb-cls-badge.vb-cls-cd { background: #f3e8ff !important; color: #6b21a8 !important; }
      .vb-cls-badge.vb-cls-zero {
        background: #f1f5f9 !important;
        color: #94a3b8 !important;
        font-weight: 500 !important;
      }
      .vb-months {
        display: flex !important;
        flex-direction: column !important;
        gap: 14px !important;
      }
      .vb-month-title {
        font-weight: 700 !important;
        font-size: 13px !important;
        color: #0f172a !important;
        margin-bottom: 6px !important;
        text-transform: capitalize !important;
      }
      .vb-cal-grid {
        display: grid !important;
        grid-template-columns: repeat(7, minmax(0, 1fr)) !important;
        gap: 6px !important;
      }
      .vb-cal-dow {
        text-align: center !important;
        font-size: 11px !important;
        font-weight: 700 !important;
        color: #64748b !important;
        padding-bottom: 2px !important;
      }
      .vb-day-cell {
        border: 1px solid #e2e8f0 !important;
        border-radius: 8px !important;
        padding: 7px 8px !important;
        min-height: 62px !important;
        cursor: pointer !important;
        display: flex !important;
        flex-direction: column !important;
        justify-content: space-between !important;
        background: #ffffff !important;
        transition: border-color 0.12s, transform 0.12s !important;
      }
      .vb-day-cell:hover {
        border-color: #007e7a !important;
        transform: translateY(-1px) !important;
      }
      .vb-day-cell.vb-selected {
        outline: 2px solid #007e7a !important;
        outline-offset: 1px !important;
      }
      .vb-day-cell.vb-empty {
        background: transparent !important;
        border: none !important;
        cursor: default !important;
        pointer-events: none !important;
      }
      .vb-day-cell.vb-empty-dashed {
        background: #fafafa !important;
        border: 1px dashed #e2e8f0 !important;
        opacity: 0.45 !important;
        cursor: default !important;
        pointer-events: none !important;
      }
      .vb-day-cell.vb-good { background: #f0fdf4 !important; border-color: #86efac !important; }
      .vb-day-cell.vb-low { background: #fefce8 !important; border-color: #fde047 !important; }
      .vb-day-cell.vb-soldout { background: #f8fafc !important; border-color: #e2e8f0 !important; color: #94a3b8 !important; }
      .vb-day-top {
        display: flex !important;
        justify-content: space-between !important;
        align-items: center !important;
      }
      .vb-day-num { font-weight: 700 !important; font-size: 12px !important; color: #0f172a !important; }
      .vb-day-count { font-size: 11px !important; font-weight: 600 !important; }
      .vb-day-cell.vb-good .vb-day-count { color: #166534 !important; }
      .vb-day-cell.vb-low .vb-day-count { color: #854d0e !important; }
      .vb-day-cell.vb-soldout .vb-day-count { color: #64748b !important; }
      .vb-day-tags { font-size: 11px !important; color: #475569 !important; }
      .vb-detail-box {
        margin-top: 12px !important;
        border: 1px solid #cbd5e1 !important;
        border-radius: 10px !important;
        padding: 12px !important;
        background: #f8fafc !important;
      }
      .vb-detail-err { color: #b91c1c !important; margin-top: 6px !important; }
      .vb-detail-muted { color: #64748b !important; }
      .vb-trip-card {
        background: #ffffff !important;
        border: 1px solid #e2e8f0 !important;
        border-radius: 8px !important;
        padding: 10px !important;
        margin-top: 8px !important;
      }
      .vb-trip-head {
        display: flex !important;
        flex-wrap: wrap !important;
        justify-content: space-between !important;
        gap: 8px !important;
        align-items: center !important;
        font-size: 12px !important;
      }
      .vb-pill {
        display: inline-block !important;
        padding: 2px 8px !important;
        border-radius: 999px !important;
        font-size: 11px !important;
        font-weight: 600 !important;
        background: #e2e8f0 !important;
        color: #1e293b !important;
      }
      .vb-pill.vb-day { background: #fef3c7 !important; color: #92400e !important; }
      .vb-pill.vb-night { background: #e0e7ff !important; color: #3730a3 !important; }
      .vb-pill.vb-good { background: #dcfce7 !important; color: #166534 !important; }
      .vb-pill.vb-low { background: #fef9c3 !important; color: #854d0e !important; }
      .vb-pill.vb-soldout { background: #f1f5f9 !important; color: #64748b !important; }
      .vb-table {
        width: 100% !important;
        border-collapse: collapse !important;
        font-size: 12px !important;
      }
      .vb-table th, .vb-table td {
        border-bottom: 1px solid #e2e8f0 !important;
        padding: 8px !important;
        text-align: left !important;
        color: #1f2937 !important;
      }
      .vb-table th {
        background: #f8fafc !important;
        font-size: 11px !important;
        font-weight: 700 !important;
        color: #475569 !important;
        position: sticky !important;
        top: 0 !important;
      }
      .vb-table tr.vb-clickable:hover {
        background: #f8fafc !important;
        cursor: pointer !important;
      }
      .vb-table td.vb-expand-cell {
        background: #f8fafc !important;
      }
      .vb-car-grid {
        display: grid !important;
        grid-template-columns: repeat(auto-fill, minmax(185px, 1fr)) !important;
        gap: 6px !important;
        margin-top: 8px !important;
      }
      .vb-car-item {
        border: 1px solid #e2e8f0 !important;
        border-radius: 6px !important;
        padding: 6px 8px !important;
        font-size: 11px !important;
        background: #f8fafc !important;
        color: #1f2937 !important;
      }
      .vb-empty-state {
        text-align: center !important;
        color: #64748b !important;
        padding: 26px 12px !important;
        font-size: 13px !important;
      }
      @media (max-width: 780px) {
        .vb-filters { grid-template-columns: 1fr 1fr !important; }
        .vb-station-pair { grid-column: span 2 !important; }
      }
    `);
  }

  // --- Captura passiva do Bearer token emitido pelo próprio site ---
  function setCapturedToken(raw, source) {
    if (!raw || typeof raw !== 'string') return;
    const cleaned = raw.replace(/^Bearer\s+/i, '').trim();
    if (cleaned.split('.').length !== 3) return;
    const isNew = cleaned !== state.token;
    if (isNew) {
      state.token = cleaned;
      state.tokenSource = source;
      if (uiRefs.tokenInput && document.activeElement !== uiRefs.tokenInput) {
        uiRefs.tokenInput.value = cleaned;
      }
      updateTokenStatus();
      // Se ainda não atualizamos as estações da API após ter token, tenta em segundo plano
      if (!state.stationsLoadedFromApi[state.estradaFerroId]) {
        loadStations(state.estradaFerroId, true);
      }
    }
  }

  const origFetch = pageWin.fetch.bind(pageWin);
  pageWin.fetch = function (input, init) {
    try {
      const headers = (init && init.headers) || (input && input.headers);
      if (headers) {
        if (headers instanceof Headers) {
          const auth = headers.get('authorization') || headers.get('Authorization');
          if (auth) setCapturedToken(auth, 'capturado da sessão');
        } else if (Array.isArray(headers)) {
          for (const [k, v] of headers) {
            if (String(k).toLowerCase() === 'authorization') setCapturedToken(v, 'capturado da sessão');
          }
        } else if (typeof headers === 'object') {
          for (const k of Object.keys(headers)) {
            if (k.toLowerCase() === 'authorization') setCapturedToken(headers[k], 'capturado da sessão');
          }
        }
      }
    } catch (_) {
      // ignora
    }
    return origFetch(input, init);
  };

  const origSetHeader = pageWin.XMLHttpRequest.prototype.setRequestHeader;
  pageWin.XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
    try {
      if (String(name).toLowerCase() === 'authorization') {
        setCapturedToken(value, 'capturado da sessão');
      }
    } catch (_) {
      // ignora
    }
    return origSetHeader.call(this, name, value);
  };

  // --- Helpers de JWT, data e formatação ---
  function decodeJwtExp(token) {
    try {
      const parts = token.replace(/^Bearer\s+/i, '').trim().split('.');
      if (parts.length !== 3) return null;
      const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
      const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
      const json = JSON.parse(atob(padded));
      return typeof json.exp === 'number' ? json.exp : null;
    } catch (_) {
      return null;
    }
  }

  function formatDuration(ms) {
    if (ms <= 0) return 'expirado';
    const totalSec = Math.floor(ms / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    if (min >= 60) {
      const h = Math.floor(min / 60);
      return `${h}h ${min % 60}min`;
    }
    if (min > 0) return `${min}min ${sec}s`;
    return `${sec}s`;
  }

  function pad2(n) {
    return String(n).padStart(2, '0');
  }

  function toIsoDate(y, m, d) {
    return `${y}-${pad2(m)}-${pad2(d)}`;
  }

  function formatBrDate(iso) {
    const [y, m, d] = iso.split('-');
    return `${d}/${m}/${y}`;
  }

  function getWeekdayShort(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    return ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'][dt.getDay()];
  }

  function isWeekend(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const dow = new Date(y, m - 1, d).getDay();
    return dow === 0 || dow === 6;
  }

  function todayIso() {
    const d = new Date();
    return toIsoDate(d.getFullYear(), d.getMonth() + 1, d.getDate());
  }

  function addDaysIso(iso, days) {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + days);
    return toIsoDate(dt.getFullYear(), dt.getMonth() + 1, dt.getDate());
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // --- API Client ---
  async function apiFetch(path, options = {}) {
    const siglaNormativa = state.estradaFerroId === 1 ? 'EFC' : 'EFVM';
    const headers = Object.assign(
      {
        Accept: 'application/json',
        'x-origem-requisicao': 'vendas',
        'x-sigla-normativa': siglaNormativa,
      },
      options.headers || {}
    );
    if (options.body) headers['Content-Type'] = 'application/json';
    if (state.token) {
      headers['Authorization'] = `Bearer ${state.token}`;
    }
    const res = await origFetch(`${API_BASE}${path}`, {
      method: options.method || 'GET',
      headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
      signal: options.signal,
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status} em ${path}${errText ? `: ${errText.slice(0, 120)}` : ''}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }

  async function loadStations(efId, silent = false) {
    // Sempre renderiza imediatamente o que já temos em memória (ex.: 30 estações da EFVM)
    if (state.stationsByEf[efId] && state.stationsByEf[efId].length > 0) {
      populateStationSelects(efId);
    }

    try {
      if (!silent) setStatus(`Atualizando estações (${efId === 2 ? 'EFVM' : 'EFC'})...`);
      const list = await apiFetch(`/estacao/estrada-ferro/${efId}`);
      if (Array.isArray(list) && list.length > 0) {
        state.stationsByEf[efId] = list;
        state.stationsLoadedFromApi[efId] = true;
        if (state.estradaFerroId === efId) {
          populateStationSelects(efId);
        }
        if (!silent) setStatus(`${list.length} estações carregadas da API.`);
      }
    } catch (err) {
      if (!silent) {
        const hasFallback = state.stationsByEf[efId] && state.stationsByEf[efId].length > 0;
        setStatus(
          hasFallback
            ? `Usando lista local da EFVM (${state.stationsByEf[efId].length} estações).`
            : `Não foi possível carregar estações: ${err.message}`,
          !hasFallback
        );
      }
    }
  }

  function populateStationSelects(efId) {
    const origemSel = uiRefs.origemSelect;
    const destinoSel = uiRefs.destinoSelect;
    if (!origemSel || !destinoSel) return;

    const list = state.stationsByEf[efId] || [];
    const prevOrigem = origemSel.value;
    const prevDestino = destinoSel.value;

    const sorted = [...list].sort((a, b) => (a.nome || '').localeCompare(b.nome || '', 'pt-BR'));
    const optionsHtml = sorted
      .map((s) => `<option value="${s.id}">${escapeHtml(s.nome)} (${escapeHtml(s.estado || s.sigla || '')})</option>`)
      .join('');

    origemSel.innerHTML = optionsHtml;
    destinoSel.innerHTML = optionsHtml;

    if (prevOrigem && list.some((s) => String(s.id) === prevOrigem)) {
      origemSel.value = prevOrigem;
    } else if (efId === 2 && list.some((s) => s.id === 32)) {
      origemSel.value = '32'; // Governador Valadares
    } else if (sorted.length >= 1) {
      origemSel.value = String(sorted[0].id);
    }

    if (prevDestino && list.some((s) => String(s.id) === prevDestino)) {
      destinoSel.value = prevDestino;
    } else if (efId === 2 && list.some((s) => s.id === 44)) {
      destinoSel.value = '44'; // Belo Horizonte
    } else if (sorted.length >= 2) {
      destinoSel.value = String(sorted[sorted.length - 1].id);
    }
  }

  // --- Agregação de assentos ---
  function summarizeCarros(assentosResp) {
    const byClass = {};
    const carros = [];
    let totalDisp = 0;
    let totalSeats = 0;

    const arr = Array.isArray(assentosResp) ? assentosResp : [];
    for (const item of arr) {
      for (const c of item.carros || []) {
        const cls = c.classeNome || `Classe ${c.classeId ?? '?'}`;
        const disp = Number(c.assentosDisponiveis) || 0;
        const tot = Number(c.totalAssentos) || 0;
        if (!byClass[cls]) byClass[cls] = { disp: 0, total: 0, classeId: c.classeId };
        byClass[cls].disp += disp;
        byClass[cls].total += tot;
        totalDisp += disp;
        totalSeats += tot;
        carros.push({
          carroNome: c.carroNome || '',
          carroPlaca: c.carroPlaca || '',
          classeNome: cls,
          classeId: c.classeId,
          assentosDisponiveis: disp,
          totalAssentos: tot,
          ocupados: Array.isArray(c.assentosOcupados) ? c.assentosOcupados.length : 0,
          restritos: Array.isArray(c.restricoes) ? c.restricoes.length : 0,
        });
      }
    }
    return { byClass, carros, totalDisp, totalSeats };
  }

  // --- Varredura com concorrência controlada ---
  async function scanDirection(dirLabel, origemId, destinoId, params, signal, progressCb) {
    const datasResp = await apiFetch('/viagens/datas', {
      method: 'POST',
      body: { idaOuVolta: dirLabel, origemId, destinoId },
      signal,
    });

    const allDates = (Array.isArray(datasResp) ? datasResp : [])
      .map((d) => toIsoDate(d.ano, d.mes, d.dia))
      .filter((iso) => iso >= params.dataInicio && iso <= params.dataFim)
      .filter((iso) => (!params.onlyWeekends ? true : isWeekend(iso)))
      .sort();

    if (allDates.length === 0) return [];

    const results = new Array(allDates.length);
    let completed = 0;
    let nextIdx = 0;
    const concurrency = 2;

    async function worker() {
      while (nextIdx < allDates.length) {
        if (signal.aborted) break;
        const i = nextIdx++;
        const iso = allDates[i];

        try {
          const viagensResp = await apiFetch('/viagens/buscar-viagens-disponiveis', {
            method: 'POST',
            body: { idaOuVolta: dirLabel, origemId, destinoId, data: iso },
            signal,
          });
          const rawTrips = Array.isArray(viagensResp && viagensResp.content) ? viagensResp.content : [];

          const trips = [];
          for (const t of rawTrips) {
            if (signal.aborted) break;
            const assentosResp = await apiFetch('/assentos/carros-ocupados', {
              method: 'POST',
              body: {
                viagemId: t.id,
                origemId,
                destinoId,
                quantidadePassagens: params.quantidadePassagens,
                tipoPassagemId: [params.tipoPassagemId],
              },
              signal,
            });
            const summary = summarizeCarros(assentosResp);
            trips.push({
              id: t.id,
              status: t.status || '',
              data: iso,
              partida: t.partida || '',
              chegada: t.chegada || '',
              noturna: Boolean(t.noturna),
              origemNome: t.estacaoOrigemNome || '',
              destinoNome: t.estacaoDestinoNome || '',
              summary,
            });
            await sleep(80);
          }

          results[i] = { date: iso, trips, error: null };
        } catch (err) {
          if (signal.aborted) break;
          if (err.status === 401 || err.status === 403) {
            throw err;
          }
          results[i] = { date: iso, trips: [], error: err.message };
        }

        completed++;
        progressCb(dirLabel, completed, allDates.length, iso);
        await sleep(120);
      }
    }

    const workers = [];
    for (let w = 0; w < Math.min(concurrency, allDates.length); w++) {
      workers.push(worker());
    }
    await Promise.all(workers);

    return results.filter(Boolean);
  }

  async function startScan() {
    if (state.scanning) return;
    const rawToken = uiRefs.tokenInput.value.trim();
    if (rawToken) {
      state.token = rawToken.replace(/^Bearer\s+/i, '').trim();
      state.tokenSource = 'manual';
      updateTokenStatus();
    }
    if (!state.token) {
      setStatus('Cole um Bearer token ou faça uma busca rápida no site para capturá-lo.', true);
      return;
    }

    const exp = decodeJwtExp(state.token);
    if (exp && exp * 1000 < Date.now()) {
      setStatus('O token parece estar expirado. Renove a sessão ou cole um novo token.', true);
      return;
    }

    const origemId = Number(uiRefs.origemSelect.value);
    const destinoId = Number(uiRefs.destinoSelect.value);
    if (!origemId || !destinoId || origemId === destinoId) {
      setStatus('Selecione origem e destino diferentes.', true);
      return;
    }

    const params = {
      dataInicio: uiRefs.dataInicio.value || todayIso(),
      dataFim: uiRefs.dataFim.value || addDaysIso(todayIso(), 30),
      qtdIda: Math.max(1, Number(uiRefs.qtdIdaInput.value) || 1),
      qtdVolta: Math.max(1, Number(uiRefs.qtdVoltaInput.value) || 1),
      tipoPassagemId: Number(uiRefs.tipoSelect.value) || 101,
      onlyWeekends: uiRefs.onlyWeekends.checked,
      directionMode: uiRefs.dirSelect.value,
    };

    if (params.dataInicio > params.dataFim) {
      setStatus('A data inicial não pode ser maior que a data final.', true);
      return;
    }

    state.scanning = true;
    state.abortCtrl = new AbortController();
    state.results = { ida: [], volta: [] };
    state.lastQtd = { ida: params.qtdIda, volta: params.qtdVolta };
    state.selectedDateKey = null;
    state.expandedTripId = null;
    updateActionButtons();
    renderResults();

    try {
      const dirs = params.directionMode === 'ambas' ? ['ida', 'volta'] : [params.directionMode];
      state.activeTab = dirs[0];
      updateTabButtons();

      for (const dir of dirs) {
        if (state.abortCtrl.signal.aborted) break;
        const oId = dir === 'ida' ? origemId : destinoId;
        const dId = dir === 'ida' ? destinoId : origemId;
        const dirParams = Object.assign({}, params, {
          quantidadePassagens: dir === 'ida' ? params.qtdIda : params.qtdVolta,
        });
        setProgress(0, `Buscando calendário de ${dir} (${dirParams.quantidadePassagens} passag.)...`);

        state.results[dir] = await scanDirection(
          dir,
          oId,
          dId,
          dirParams,
          state.abortCtrl.signal,
          (dLabel, done, total, iso) => {
            const pct = Math.round((done / total) * 100);
            setProgress(pct, `${dLabel.toUpperCase()} (${dirParams.quantidadePassagens}p): ${done}/${total} dias (${formatBrDate(iso)})`);
          }
        );
        renderResults();
      }

      if (state.abortCtrl.signal.aborted) {
        setStatus('Varredura cancelada pelo usuário.');
      } else {
        const totalIda = state.results.ida.length;
        const totalVolta = state.results.volta.length;
        setProgress(100, 'Concluído!');
        setStatus(`Pronto! ${totalIda} dia(s) de ida${params.directionMode === 'ambas' ? ` e ${totalVolta} dia(s) de volta` : ''} analisados.`);
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        setStatus('Varredura cancelada.');
      } else if (err.status === 401 || err.status === 403) {
        setStatus('Token recusado (401/403). Renove o login ou cole um token válido.', true);
      } else {
        setStatus(`Erro durante a varredura: ${err.message}`, true);
      }
    } finally {
      state.scanning = false;
      state.abortCtrl = null;
      updateActionButtons();
    }
  }

  function cancelScan() {
    if (state.abortCtrl) state.abortCtrl.abort();
  }

  // --- Filtros de exibição ---
  const CLASS_META = [
    { key: 'Executivo', abbr: 'EX', cls: 'vb-cls-ex', refId: 'clsExecutivo' },
    { key: 'Econômico', abbr: 'EC', cls: 'vb-cls-ec', refId: 'clsEconomico' },
    { key: 'Cadeirante', abbr: 'CD', cls: 'vb-cls-cd', refId: 'clsCadeirante' },
  ];

  function getSelectedClasses() {
    return CLASS_META.filter((m) => uiRefs[m.refId] && uiRefs[m.refId].checked).map((m) => m.key);
  }

  function getClassMeta(name) {
    return CLASS_META.find((m) => m.key === name) || null;
  }

  function getFilteredDayEntries(dir) {
    const periodoFilter = uiRefs.periodoSelect.value;
    const selectedClasses = getSelectedClasses();
    const hideSoldOut = uiRefs.hideSoldOut.checked;
    const requiredQty = state.lastQtd[dir] || 1;

    const list = state.results[dir] || [];
    return list
      .map((day) => {
        const trips = day.trips.filter((t) => {
          if (periodoFilter === 'diurna' && t.noturna) return false;
          if (periodoFilter === 'noturna' && !t.noturna) return false;
          return true;
        });

        let avail = 0;
        let hasEnough = false;
        const byClass = { Executivo: 0, Econômico: 0, Cadeirante: 0 };

        for (const t of trips) {
          let tripAvail = 0;
          for (const clsName of selectedClasses) {
            const disp = t.summary.byClass[clsName] ? t.summary.byClass[clsName].disp : 0;
            byClass[clsName] = (byClass[clsName] || 0) + disp;
            tripAvail += disp;
          }
          avail += tripAvail;
          if (selectedClasses.length > 0 && tripAvail >= requiredQty) hasEnough = true;
        }

        return { date: day.date, trips, error: day.error, avail, byClass, requiredQty, hasEnough };
      })
      .filter((day) => (hideSoldOut ? day.hasEnough : true));
  }

  function getSeatColorClass(avail, requiredQty = 1) {
    if (avail < requiredQty) return 'vb-soldout';
    if (avail <= Math.max(5, requiredQty + 2)) return 'vb-low';
    return 'vb-good';
  }

  // --- Exportação CSV ---
  function exportCsv() {
    const dir = state.activeTab;
    const days = getFilteredDayEntries(dir);
    if (days.length === 0) {
      setStatus('Nada para exportar na aba atual.', true);
      return;
    }

    const header = ['Direcao', 'Data', 'DiaSemana', 'ViagemId', 'Periodo', 'Partida', 'Chegada', 'Status', 'TotalDisponivel', 'Executivo', 'Economico', 'Cadeirante'];
    const rows = [header.join(';')];
    for (const day of days) {
      for (const t of day.trips) {
        const ex = t.summary.byClass['Executivo']?.disp ?? 0;
        const ec = t.summary.byClass['Econômico']?.disp ?? 0;
        const ca = t.summary.byClass['Cadeirante']?.disp ?? 0;
        rows.push([
          dir,
          formatBrDate(day.date),
          getWeekdayShort(day.date),
          t.id,
          t.noturna ? 'Noturna' : 'Diurna',
          t.partida,
          t.chegada,
          t.status,
          t.summary.totalDisp,
          ex,
          ec,
          ca,
        ].join(';'));
      }
    }

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `vale-disponibilidade-${dir}-${todayIso()}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // --- Interface ---
  function buildUI() {
    if (document.getElementById('vb-root')) return;

    injectStyles();

    const root = document.createElement('div');
    root.id = 'vb-root';
    root.className = 'vb-root';
    root.innerHTML = `
      <button class="vb-fab" id="vb-fabBtn" type="button" title="Abrir buscador de disponibilidade">
        <span>🚆</span><span>Buscar datas</span>
      </button>

      <div class="vb-backdrop" id="vb-backdrop">
        <div class="vb-modal" role="dialog" aria-label="Buscador de Disponibilidade Vale">
          <div class="vb-header">
            <div>
              <h2>Buscador de Disponibilidade — Trem de Passageiros</h2>
              <div class="vb-sub">Varre automaticamente as datas com viagem e exibe assentos livres por classe (token mantido só em memória)</div>
            </div>
            <button class="vb-close-btn" id="vb-closeBtn" type="button" title="Fechar">&times;</button>
          </div>

          <div class="vb-body">
            <div class="vb-token-row">
              <input id="vb-tokenInput" type="password" placeholder="Token capturado automaticamente da sessão (ou cole o Bearer JWT aqui)" autocomplete="off" />
              <span class="vb-token-badge vb-warn" id="vb-tokenBadge">Sem token</span>
            </div>

            <div class="vb-filters">
              <div class="vb-field">
                <label for="vb-efSelect">Ferrovia</label>
                <select id="vb-efSelect">
                  <option value="2">EFVM (Vitória–Minas)</option>
                  <option value="1">EFC (Carajás)</option>
                </select>
              </div>

              <div class="vb-station-pair">
                <div class="vb-field">
                  <label for="vb-origemSelect">Origem</label>
                  <select id="vb-origemSelect"></select>
                </div>
                <button class="vb-swap-btn" id="vb-swapBtn" type="button" title="Inverter origem e destino">⇄</button>
                <div class="vb-field">
                  <label for="vb-destinoSelect">Destino</label>
                  <select id="vb-destinoSelect"></select>
                </div>
              </div>

              <div class="vb-field">
                <label for="vb-dirSelect">Sentido</label>
                <select id="vb-dirSelect">
                  <option value="ambas">Ida e Volta</option>
                  <option value="ida">Somente Ida</option>
                  <option value="volta">Somente Volta</option>
                </select>
              </div>

              <div class="vb-field">
                <label for="vb-dataInicio">De</label>
                <input id="vb-dataInicio" type="date" />
              </div>

              <div class="vb-field">
                <label for="vb-dataFim">Até</label>
                <input id="vb-dataFim" type="date" />
              </div>

              <div class="vb-field">
                <label for="vb-tipoSelect">Tipo de passagem</label>
                <select id="vb-tipoSelect">
                  ${DEFAULT_TIPO_PASSAGEM.map((t) => `<option value="${t.id}">${escapeHtml(t.descricao)} (${t.id})</option>`).join('')}
                </select>
              </div>

              <div class="vb-field">
                <label for="vb-qtdIdaInput">Passagens (Ida)</label>
                <input id="vb-qtdIdaInput" type="number" min="1" max="10" value="1" />
              </div>

              <div class="vb-field">
                <label for="vb-qtdVoltaInput">Passagens (Volta)</label>
                <input id="vb-qtdVoltaInput" type="number" min="1" max="10" value="1" />
              </div>

              <div class="vb-field">
                <label for="vb-periodoSelect">Período (filtro visual)</label>
                <select id="vb-periodoSelect">
                  <option value="todos">Todos (Diurna + Noturna)</option>
                  <option value="diurna">Somente Diurna</option>
                  <option value="noturna">Somente Noturna</option>
                </select>
              </div>

            </div>

            <div class="vb-class-filter-row">
              <span class="vb-class-filter-label">Classes exibidas:</span>
              <label class="vb-class-toggle"><input type="checkbox" id="vb-clsExecutivo" checked /><i class="vb-dot vb-cls-ex"></i>Executivo (EX)</label>
              <label class="vb-class-toggle"><input type="checkbox" id="vb-clsEconomico" checked /><i class="vb-dot vb-cls-ec"></i>Econômico (EC)</label>
              <label class="vb-class-toggle"><input type="checkbox" id="vb-clsCadeirante" checked /><i class="vb-dot vb-cls-cd"></i>Cadeirante (CD)</label>
            </div>

            <div class="vb-checks-row">
              <div class="vb-checks">
                <label><input type="checkbox" id="vb-onlyWeekends" /> Só fins de semana</label>
                <label><input type="checkbox" id="vb-hideSoldOut" /> Ocultar esgotados</label>
              </div>
              <div class="vb-actions">
                <button class="vb-btn vb-btn-ghost" id="vb-exportBtn" type="button">Exportar CSV</button>
                <button class="vb-btn vb-btn-danger vb-hidden" id="vb-cancelBtn" type="button">Cancelar</button>
                <button class="vb-btn vb-btn-primary" id="vb-scanBtn" type="button">Buscar disponibilidade</button>
              </div>
            </div>

            <div class="vb-progress-wrap" id="vb-progressWrap">
              <progress class="vb-progress" id="vb-progressBar" max="100" value="0"></progress>
              <div class="vb-status-line" id="vb-progressText"></div>
            </div>
            <div class="vb-status-line" id="vb-statusLine"></div>

            <div class="vb-toolbar">
              <div class="vb-tabs">
                <button class="vb-tab vb-active" id="vb-tabIda" type="button">Ida</button>
                <button class="vb-tab" id="vb-tabVolta" type="button">Volta</button>
              </div>
              <div class="vb-legend">
                <span><i class="vb-dot vb-good"></i>&gt; 5</span>
                <span><i class="vb-dot vb-low"></i>Poucos</span>
                <span><i class="vb-dot vb-soldout"></i>Esgotado</span>
                <span>|</span>
                <span><i class="vb-dot vb-cls-ex"></i>EX</span>
                <span><i class="vb-dot vb-cls-ec"></i>EC</span>
                <span><i class="vb-dot vb-cls-cd"></i>CD</span>
              </div>
              <div class="vb-tabs">
                <button class="vb-tab vb-active" id="vb-viewCalBtn" type="button">Calendário</button>
                <button class="vb-tab" id="vb-viewTblBtn" type="button">Tabela</button>
              </div>
            </div>

            <div id="vb-resultsContainer">
              <div class="vb-empty-state">Clique em <strong>Buscar disponibilidade</strong> para ver os dias com assentos livres.</div>
            </div>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(root);

    const ids = [
      'fabBtn', 'backdrop', 'closeBtn', 'tokenInput', 'tokenBadge',
      'efSelect', 'origemSelect', 'destinoSelect', 'swapBtn', 'dirSelect',
      'dataInicio', 'dataFim', 'tipoSelect', 'qtdIdaInput', 'qtdVoltaInput', 'periodoSelect',
      'clsExecutivo', 'clsEconomico', 'clsCadeirante', 'onlyWeekends', 'hideSoldOut', 'exportBtn',
      'cancelBtn', 'scanBtn', 'progressWrap', 'progressBar', 'progressText',
      'statusLine', 'tabIda', 'tabVolta', 'viewCalBtn', 'viewTblBtn',
      'resultsContainer',
    ];
    for (const id of ids) uiRefs[id] = document.getElementById(`vb-${id}`);

    // Popula estações imediatamente (fallback EFVM já embutido)
    populateStationSelects(state.estradaFerroId);

    // Defaults de data (hoje até +30 dias)
    uiRefs.dataInicio.value = todayIso();
    uiRefs.dataFim.value = addDaysIso(todayIso(), 30);

    // Eventos
    uiRefs.fabBtn.addEventListener('click', () => {
      uiRefs.backdrop.classList.add('vb-open');
      populateStationSelects(state.estradaFerroId);
      if (!state.stationsLoadedFromApi[state.estradaFerroId]) {
        loadStations(state.estradaFerroId, true);
      }
      updateTokenStatus();
    });
    uiRefs.closeBtn.addEventListener('click', () => uiRefs.backdrop.classList.remove('vb-open'));
    uiRefs.backdrop.addEventListener('click', (e) => {
      if (e.target === uiRefs.backdrop) uiRefs.backdrop.classList.remove('vb-open');
    });

    uiRefs.tokenInput.addEventListener('input', () => {
      const val = uiRefs.tokenInput.value.trim().replace(/^Bearer\s+/i, '').trim();
      state.token = val;
      state.tokenSource = val ? 'manual' : '';
      updateTokenStatus();
      if (val && !state.stationsLoadedFromApi[state.estradaFerroId]) {
        loadStations(state.estradaFerroId, true);
      }
    });

    uiRefs.efSelect.addEventListener('change', () => {
      state.estradaFerroId = Number(uiRefs.efSelect.value);
      loadStations(state.estradaFerroId, false);
    });

    uiRefs.dirSelect.addEventListener('change', updateDirectionInputs);
    updateDirectionInputs();

    uiRefs.swapBtn.addEventListener('click', () => {
      const tmp = uiRefs.origemSelect.value;
      uiRefs.origemSelect.value = uiRefs.destinoSelect.value;
      uiRefs.destinoSelect.value = tmp;
    });

    uiRefs.scanBtn.addEventListener('click', startScan);
    uiRefs.cancelBtn.addEventListener('click', cancelScan);
    uiRefs.exportBtn.addEventListener('click', exportCsv);

    uiRefs.periodoSelect.addEventListener('change', renderResults);
    uiRefs.clsExecutivo.addEventListener('change', renderResults);
    uiRefs.clsEconomico.addEventListener('change', renderResults);
    uiRefs.clsCadeirante.addEventListener('change', renderResults);
    uiRefs.hideSoldOut.addEventListener('change', renderResults);

    uiRefs.tabIda.addEventListener('click', () => {
      state.activeTab = 'ida';
      state.selectedDateKey = null;
      updateTabButtons();
      renderResults();
    });
    uiRefs.tabVolta.addEventListener('click', () => {
      state.activeTab = 'volta';
      state.selectedDateKey = null;
      updateTabButtons();
      renderResults();
    });

    uiRefs.viewCalBtn.addEventListener('click', () => {
      state.viewMode = 'calendar';
      updateTabButtons();
      renderResults();
    });
    uiRefs.viewTblBtn.addEventListener('click', () => {
      state.viewMode = 'table';
      updateTabButtons();
      renderResults();
    });

    if (state.token) {
      uiRefs.tokenInput.value = state.token;
    }

    setInterval(updateTokenStatus, 10000);
    updateTokenStatus();
  }

  function updateTokenStatus() {
    if (!uiRefs.tokenBadge) return;
    if (!state.token) {
      uiRefs.tokenBadge.textContent = 'Sem token';
      uiRefs.tokenBadge.className = 'vb-token-badge vb-warn';
      return;
    }
    const exp = decodeJwtExp(state.token);
    if (!exp) {
      uiRefs.tokenBadge.textContent = 'Token inválido';
      uiRefs.tokenBadge.className = 'vb-token-badge vb-bad';
      return;
    }
    const remaining = exp * 1000 - Date.now();
    if (remaining <= 0) {
      uiRefs.tokenBadge.textContent = 'Token expirado';
      uiRefs.tokenBadge.className = 'vb-token-badge vb-bad';
    } else if (remaining < 5 * 60 * 1000) {
      uiRefs.tokenBadge.textContent = `Expira em ${formatDuration(remaining)}`;
      uiRefs.tokenBadge.className = 'vb-token-badge vb-warn';
    } else {
      uiRefs.tokenBadge.textContent = `Válido · ${formatDuration(remaining)}`;
      uiRefs.tokenBadge.className = 'vb-token-badge vb-ok';
    }
  }

  function updateActionButtons() {
    uiRefs.scanBtn.disabled = state.scanning;
    uiRefs.cancelBtn.classList.toggle('vb-hidden', !state.scanning);
    uiRefs.progressWrap.classList.toggle('vb-visible', state.scanning || uiRefs.progressBar.value === 100);
  }

  function updateDirectionInputs() {
    const mode = uiRefs.dirSelect.value;
    uiRefs.qtdIdaInput.disabled = mode === 'volta';
    uiRefs.qtdVoltaInput.disabled = mode === 'ida';
  }

  function updateTabButtons() {
    const qtdIda = state.lastQtd.ida || 1;
    const qtdVolta = state.lastQtd.volta || 1;
    uiRefs.tabIda.textContent = `Ida (${qtdIda}p)`;
    uiRefs.tabVolta.textContent = `Volta (${qtdVolta}p)`;
    uiRefs.tabIda.classList.toggle('vb-active', state.activeTab === 'ida');
    uiRefs.tabVolta.classList.toggle('vb-active', state.activeTab === 'volta');
    uiRefs.viewCalBtn.classList.toggle('vb-active', state.viewMode === 'calendar');
    uiRefs.viewTblBtn.classList.toggle('vb-active', state.viewMode === 'table');
  }

  function setStatus(msg, isError = false) {
    if (!uiRefs.statusLine) return;
    uiRefs.statusLine.textContent = msg;
    uiRefs.statusLine.classList.toggle('vb-error', isError);
  }

  function setProgress(pct, text) {
    uiRefs.progressWrap.classList.add('vb-visible');
    uiRefs.progressBar.value = Math.max(0, Math.min(100, pct));
    uiRefs.progressText.textContent = text;
  }

  function renderResults() {
    const container = uiRefs.resultsContainer;
    if (!container) return;

    const raw = state.results[state.activeTab] || [];
    if (raw.length === 0) {
      container.innerHTML = `<div class="vb-empty-state">${state.scanning ? 'Consultando API da Vale...' : 'Nenhum resultado carregado para esta aba.'}</div>`;
      return;
    }

    const days = getFilteredDayEntries(state.activeTab);
    if (days.length === 0) {
      container.innerHTML = `<div class="vb-empty-state">Nenhum dia corresponde aos filtros atuais.</div>`;
      return;
    }

    if (state.viewMode === 'calendar') {
      renderCalendarView(container, days);
    } else {
      renderTableView(container, days);
    }
  }

  function renderCalendarView(container, days) {
    const byMonth = new Map();
    for (const d of days) {
      const mk = d.date.slice(0, 7);
      if (!byMonth.has(mk)) byMonth.set(mk, []);
      byMonth.get(mk).push(d);
    }

    const monthFmt = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
    let html = '<div class="vb-months">';

    for (const [mk, monthDays] of byMonth.entries()) {
      const [y, m] = mk.split('-').map(Number);
      const title = monthFmt.format(new Date(y, m - 1, 1));
      const dayMap = new Map(monthDays.map((d) => [d.date, d]));
      const firstDow = new Date(y, m - 1, 1).getDay();
      const daysInMonth = new Date(y, m, 0).getDate();

      html += `<div><div class="vb-month-title">${escapeHtml(title)}</div>`;
      html += `<div class="vb-cal-grid">`;
      for (const dow of ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb']) {
        html += `<div class="vb-cal-dow">${dow}</div>`;
      }
      for (let pad = 0; pad < firstDow; pad++) {
        html += `<div class="vb-day-cell vb-empty"></div>`;
      }
      for (let dayNum = 1; dayNum <= daysInMonth; dayNum++) {
        const iso = toIsoDate(y, m, dayNum);
        const entry = dayMap.get(iso);
        if (!entry) {
          html += `<div class="vb-day-cell vb-empty-dashed"><span class="vb-day-num">${dayNum}</span></div>`;
          continue;
        }
        const cls = entry.error ? 'vb-soldout' : (entry.hasEnough ? getSeatColorClass(entry.avail, entry.requiredQty) : 'vb-soldout');
        const selected = state.selectedDateKey === iso ? 'vb-selected' : '';
        const hasDay = entry.trips.some((t) => !t.noturna);
        const hasNight = entry.trips.some((t) => t.noturna);
        const tags = entry.error ? 'erro' : `${hasDay ? '☀' : ''}${hasNight ? ' 🌙' : ''}`.trim();
        const labelText = entry.error
          ? 'Erro'
          : (!entry.hasEnough && entry.avail > 0)
            ? `${entry.avail} (<${entry.requiredQty})`
            : `${entry.avail} ${entry.avail === 1 ? 'assento' : 'assentos'}`;

        const selectedClasses = getSelectedClasses();
        const classBadgesHtml = entry.error
          ? ''
          : selectedClasses
              .map((clsName) => {
                const meta = getClassMeta(clsName);
                const count = entry.byClass[clsName] || 0;
                const badgeCls = count > 0 ? meta.cls : 'vb-cls-zero';
                return `<span class="vb-cls-badge ${badgeCls}" title="${escapeHtml(clsName)}: ${count} livre(s)">${meta.abbr}:${count}</span>`;
              })
              .join('');

        html += `
          <div class="vb-day-cell ${cls} ${selected}" data-date="${iso}">
            <div class="vb-day-top">
              <span class="vb-day-num">${dayNum}</span>
              <span class="vb-day-tags">${tags}</span>
            </div>
            <div class="vb-day-count">${labelText}</div>
            ${classBadgesHtml ? `<div class="vb-cls-badges">${classBadgesHtml}</div>` : ''}
          </div>
        `;
      }
      html += `</div></div>`;
    }
    html += '</div>';

    const selectedEntry = days.find((d) => d.date === state.selectedDateKey);
    if (selectedEntry) {
      html += `<div class="vb-detail-box"><strong>${formatBrDate(selectedEntry.date)} (${getWeekdayShort(selectedEntry.date)})</strong>`;
      if (selectedEntry.error) {
        html += `<div class="vb-detail-err">Erro: ${escapeHtml(selectedEntry.error)}</div>`;
      } else if (selectedEntry.trips.length === 0) {
        html += `<div class="vb-detail-muted">Nenhuma viagem encontrada para os filtros selecionados.</div>`;
      } else {
        for (const t of selectedEntry.trips) {
          html += renderTripCardHtml(t);
        }
      }
      html += `</div>`;
    }

    container.innerHTML = html;

    container.querySelectorAll('.vb-day-cell[data-date]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedDateKey = el.getAttribute('data-date');
        renderResults();
      });
    });
  }

  function renderTripCardHtml(t) {
    const reqQty = state.lastQtd[state.activeTab] || 1;
    const classPills = Object.entries(t.summary.byClass)
      .map(([name, info]) => {
        const meta = getClassMeta(name);
        const dotHtml = meta ? `<i class="vb-dot ${meta.cls}"></i>` : '';
        const c = getSeatColorClass(info.disp, reqQty);
        return `<span class="vb-pill ${c}">${dotHtml}${escapeHtml(name)}: ${info.disp}/${info.total}</span>`;
      })
      .join(' ');

    const carItems = t.summary.carros
      .map(
        (c) => `
          <div class="vb-car-item">
            <strong>${escapeHtml(c.carroNome)}</strong> (Carro ${escapeHtml(c.carroPlaca)})<br/>
            ${escapeHtml(c.classeNome)}: <strong>${c.assentosDisponiveis}</strong>/${c.totalAssentos} livres<br/>
            <span class="vb-detail-muted">Ocup.: ${c.ocupados} · Restr.: ${c.restritos}</span>
          </div>
        `
      )
      .join('');

    return `
      <div class="vb-trip-card">
        <div class="vb-trip-head">
          <div>
            <span class="vb-pill ${t.noturna ? 'vb-night' : 'vb-day'}">${t.noturna ? '🌙 Noturna' : '☀ Diurna'}</span>
            <strong>${escapeHtml(t.partida)} → ${escapeHtml(t.chegada)}</strong>
            <span class="vb-detail-muted">(Viagem #${t.id})</span>
          </div>
          <div>${classPills || '<span class="vb-pill vb-soldout">Sem carros</span>'}</div>
        </div>
        <div class="vb-car-grid">${carItems}</div>
      </div>
    `;
  }

  function renderTableView(container, days) {
    let html = `
      <table class="vb-table">
        <thead>
          <tr>
            <th>Data</th>
            <th>Período</th>
            <th>Horário</th>
            <th>Viagem</th>
            <th>Executivo</th>
            <th>Econômico</th>
            <th>Cadeirante</th>
            <th>Total</th>
          </tr>
        </thead>
        <tbody>
    `;

    for (const d of days) {
      for (const t of d.trips) {
        const ex = t.summary.byClass['Executivo'];
        const ec = t.summary.byClass['Econômico'];
        const ca = t.summary.byClass['Cadeirante'];
        const totCls = getSeatColorClass(t.summary.totalDisp, d.requiredQty);
        const expanded = state.expandedTripId === t.id;

        html += `
          <tr class="vb-clickable" data-trip-id="${t.id}">
            <td><strong>${formatBrDate(d.date)}</strong> <span class="vb-detail-muted">${getWeekdayShort(d.date)}</span></td>
            <td><span class="vb-pill ${t.noturna ? 'vb-night' : 'vb-day'}">${t.noturna ? 'Noturna' : 'Diurna'}</span></td>
            <td>${escapeHtml(t.partida)} → ${escapeHtml(t.chegada)}</td>
            <td>#${t.id}</td>
            <td>${ex ? `${ex.disp}/${ex.total}` : '—'}</td>
            <td>${ec ? `${ec.disp}/${ec.total}` : '—'}</td>
            <td>${ca ? `${ca.disp}/${ca.total}` : '—'}</td>
            <td><span class="vb-pill ${totCls}">${t.summary.totalDisp}</span></td>
          </tr>
        `;
        if (expanded) {
          html += `<tr><td colspan="8" class="vb-expand-cell">${renderTripCardHtml(t)}</td></tr>`;
        }
      }
    }

    html += `</tbody></table>`;
    container.innerHTML = html;

    container.querySelectorAll('tr[data-trip-id]').forEach((row) => {
      row.addEventListener('click', () => {
        const id = Number(row.getAttribute('data-trip-id'));
        state.expandedTripId = state.expandedTripId === id ? null : id;
        renderResults();
      });
    });
  }

  if (document.body) {
    buildUI();
  } else {
    document.addEventListener('DOMContentLoaded', buildUI, { once: true });
  }
})();
