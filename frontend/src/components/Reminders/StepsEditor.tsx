import { KeyboardEvent, useEffect, useRef } from 'react';
import { FaArrowDown, FaArrowUp, FaPlus, FaTimes } from 'react-icons/fa';
import type { ReminderStep } from '../../types';

const MAX_STEPS = 50;

/** La lista de pasos de un recordatorio. Intro añade otro; Retroceso en uno vacío lo quita. */
export function StepsEditor({
  steps,
  onChange,
}: {
  steps: ReminderStep[];
  onChange: (steps: ReminderStep[]) => void;
}) {
  const root = useRef<HTMLDivElement>(null);
  const focusId = useRef<string | null>(null);
  useEffect(() => {
    if (focusId.current === null) return;
    root.current
      ?.querySelector<HTMLElement>(
        focusId.current ? `[data-step="${focusId.current}"]` : '.add-step'
      )
      ?.focus();
    focusId.current = null;
  }, [steps]);

  const change = (id: string, patch: Partial<ReminderStep>) =>
    onChange(steps.map(step => (step.id === id ? { ...step, ...patch } : step)));
  const addAfter = (index: number) => {
    if (steps.length >= MAX_STEPS) return;
    const step = { id: crypto.randomUUID(), text: '', done: false };
    focusId.current = step.id;
    onChange([...steps.slice(0, index + 1), step, ...steps.slice(index + 1)]);
  };
  const remove = (index: number) => {
    focusId.current = (steps[index - 1] ?? steps[index + 1])?.id ?? '';
    onChange(steps.filter((_, at) => at !== index));
  };
  const move = (index: number, by: number) => {
    const next = [...steps];
    const [step] = next.splice(index, 1);
    next.splice(index + by, 0, step);
    onChange(next);
  };
  const keyDown = (event: KeyboardEvent, index: number) => {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter') {
      event.preventDefault();
      if (steps[index].text.trim()) addAfter(index);
    } else if (event.key === 'Backspace' && !steps[index].text) {
      event.preventDefault();
      remove(index);
    }
  };

  return (
    <div ref={root} className="steps-editor" role="group" aria-label="Pasos">
      {steps.map((step, index) => {
        const name = step.text.trim() || `paso ${index + 1}`;
        return (
          <div key={step.id} className="step-edit">
            <input
              type="checkbox"
              checked={step.done}
              aria-label={`Hecho: ${name}`}
              onChange={event => change(step.id, { done: event.target.checked })}
            />
            <input
              data-step={step.id}
              value={step.text}
              maxLength={200}
              enterKeyHint="next"
              aria-label={`Paso ${index + 1}`}
              placeholder="Escribe un paso"
              onChange={event => change(step.id, { text: event.target.value })}
              onKeyDown={event => keyDown(event, index)}
            />
            {steps.length > 1 && (
              <>
                <button
                  type="button"
                  className="round-button"
                  aria-label={`Subir ${name}`}
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                >
                  <FaArrowUp aria-hidden />
                </button>
                <button
                  type="button"
                  className="round-button"
                  aria-label={`Bajar ${name}`}
                  disabled={index === steps.length - 1}
                  onClick={() => move(index, 1)}
                >
                  <FaArrowDown aria-hidden />
                </button>
              </>
            )}
            <button
              type="button"
              className="round-button"
              aria-label={`Quitar ${name}`}
              onClick={() => remove(index)}
            >
              <FaTimes aria-hidden />
            </button>
          </div>
        );
      })}
      {steps.length < MAX_STEPS && (
        <button type="button" className="add-step" onClick={() => addAfter(steps.length - 1)}>
          <FaPlus aria-hidden /> Añadir un paso
        </button>
      )}
    </div>
  );
}
