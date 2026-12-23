import api from './api';
import { authService } from './auth';
import { mediaCookieRevision } from './sessionLifecycle';

export interface ExportSummary {
  notes: number;
  // No se llama "images": el cliente convierte ese campo en la lista de fotos de una nota.
  imageCount: number;
  imageBytes: number;
}

export const notesExport = {
  /**
   * Renueva la cookie con la que baja el archivo, para que no caduque a media descarga, y dice qué
   * va a llevar. Los errores salen aquí: los de la propia descarga los enseña el navegador.
   */
  prepare: async (): Promise<ExportSummary> => {
    await authService.refreshMediaCookies(mediaCookieRevision());
    return (await api.get('/media/export/summary')).data;
  },

  /** La guarda el navegador, sin pasar por la memoria de la página. */
  download: () => {
    const link = document.createElement('a');
    link.href = '/api/media/export';
    link.download = '';
    document.body.append(link);
    link.click();
    link.remove();
  },
};
