import React from 'react';
import { FaArrowUp, FaExclamationTriangle, FaMobileAlt } from 'react-icons/fa';
import type { Upload } from './uploads';
import '../../styles/phone.css';

const MARKS = {
  waiting: { text: 'Por subir', Icon: FaMobileAlt },
  uploading: { text: 'Subiendo...', Icon: FaArrowUp },
  clash: { text: 'Cambió en dos sitios', Icon: FaExclamationTriangle },
  rejected: { text: 'No se ha podido subir', Icon: FaExclamationTriangle },
};

/** En la tarjeta de una nota, en lugar de la fecha mientras no esté al día. */
export function UploadMark({ upload }: { upload: Upload }) {
  const { text, Icon } = MARKS[upload];
  return (
    <span className={`upload-mark upload-${upload}`}>
      <Icon aria-hidden="true" />
      {text}
    </span>
  );
}
