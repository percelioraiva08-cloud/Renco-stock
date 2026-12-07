export interface StockVelocityConfig {
  fastMaxDays: number; // Ex: 30 (dias de cobertura <= 30 constituem Rápida rotação)
  fastMinTurnover: number; // Ex: 2.0 (ou giros >= 2.0)
  normalMaxDays: number; // Ex: 90 (dias de cobertura <= 90 constituem Rotação Normal)
  normalMinTurnover: number; // Ex: 0.5 (ou giros >= 0.5)
  slowMaxDays: number; // Ex: 180 (dias de cobertura para Rotação Lenta)
  deadDaysThreshold: number; // Ex: 90 (dias sem saídas para ser considerado Sem Movimento / Parado)
  analysisPeriodDays: number; // Ex: 90 (janela de análise histórica de saídas em dias)
}

export const DEFAULT_VELOCITY_CONFIG: StockVelocityConfig = {
  fastMaxDays: 30,
  fastMinTurnover: 2.0,
  normalMaxDays: 90,
  normalMinTurnover: 0.5,
  slowMaxDays: 180,
  deadDaysThreshold: 90,
  analysisPeriodDays: 90,
};

const CONFIG_KEY = 'renco_stock_velocity_config';
const EVENT_NAME = 'renco_velocity_config_updated';

/**
 * Obtém a configuração ativa de parâmetros de rotação/velocidade do estoque.
 */
export function getVelocityConfig(): StockVelocityConfig {
  try {
    const raw = localStorage.getItem(CONFIG_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return { ...DEFAULT_VELOCITY_CONFIG, ...parsed };
    }
  } catch (e) {
    console.warn('Erro ao carregar parâmetros de rotação de estoque:', e);
  }
  return DEFAULT_VELOCITY_CONFIG;
}

/**
 * Guarda a nova configuração e notifica os componentes em tempo real.
 */
export function saveVelocityConfig(config: StockVelocityConfig): void {
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: config }));
  } catch (e) {
    console.warn('Erro ao guardar parâmetros de rotação de estoque:', e);
  }
}

/**
 * Inscreve-se para reagir a alterações na configuração de velocidade em tempo real.
 */
export function subscribeVelocityConfig(callback: (config: StockVelocityConfig) => void): () => void {
  const handler = (e: Event) => {
    const custom = e as CustomEvent<StockVelocityConfig>;
    if (custom.detail) {
      callback(custom.detail);
    } else {
      callback(getVelocityConfig());
    }
  };
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener('storage', handler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener('storage', handler);
  };
}
