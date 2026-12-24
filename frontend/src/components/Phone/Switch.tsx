interface SwitchProps {
  label: string;
  detail: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}

/** Una fila de "En este dispositivo" que se enciende y se apaga. */
export function Switch({ label, detail, on, disabled, onChange }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      className="phone-row phone-switch"
      disabled={disabled}
      onClick={() => onChange(!on)}
    >
      <span>
        {label}
        <small>{detail}</small>
      </span>
      <i aria-hidden="true" />
    </button>
  );
}
