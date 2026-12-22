import { useCallback, useState } from 'react';
import { formatDateForInput } from '../utils/dateFormatter';

// Con el año a medias el navegador ya entrega una fecha: 0002, 0020 y 0202 antes de 2026. También
// admite años de hasta seis cifras, que Date no sabe leer
const isComplete = (day: string) => /^[1-9]\d{3}-/.test(day);

/**
 * Campo de fecha que se puede escribir con el teclado: lo que aún no es una fecha completa se queda
 * en el campo, bloquea el envío y no sale de aquí.
 */
export function useDateInput(value: Date, onSelect: (day: string) => void) {
  const [draft, setDraft] = useState<string | null>(null);
  const clearDraft = useCallback(() => setDraft(null), []);

  return {
    dateError: draft === null ? '' : 'Elige una fecha válida',
    clearDraft,
    dateValue: draft ?? formatDateForInput(value),
    handleDateChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      const day = e.target.value;
      if (!isComplete(day)) {
        setDraft(day);
        return;
      }
      setDraft(null);
      onSelect(day);
    },
  };
}
