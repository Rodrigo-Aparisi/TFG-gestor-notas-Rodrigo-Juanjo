/** Mensaje de un campo: el campo lo enlaza con `aria-describedby` y el mismo `id`. */
export const FieldError = ({ id, text }: { id: string; text?: string }) =>
  text ? (
    <p id={id} className="field-error">
      {text}
    </p>
  ) : null;
