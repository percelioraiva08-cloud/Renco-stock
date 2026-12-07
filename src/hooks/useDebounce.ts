import { useState, useEffect } from 'react';

/**
 * Hook para debounce de valores (ex.: termos de pesquisa)
 * Evita recálculos pesados em arrays com milhares de itens a cada batimento de tecla.
 */
export function useDebounce<T>(value: T, delayMs: number = 200): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedValue(value);
    }, delayMs);

    return () => {
      clearTimeout(handler);
    };
  }, [value, delayMs]);

  return debouncedValue;
}
