import { LocalIcon } from '../LocalIcon';
import React from 'react';
import { PrivateImage } from '../PrivateImage';
interface NoteImageProps {
  imageUrl: string;
  index: number;
  onDelete?: () => void;
}
const NoteImage: React.FC<NoteImageProps> = ({ imageUrl, index, onDelete }) => (
  <div className="note-image-container">
    <PrivateImage src={imageUrl} alt={`Imagen ${index + 1}`} className="note-image" />
    {onDelete && (
      <button
        title="Eliminar imagen"
        className="delete-image-button"
        onClick={e => {
          e.stopPropagation();
          onDelete();
        }}
      >
        <LocalIcon className="fas fa-times" />
      </button>
    )}
  </div>
);
export default NoteImage;
