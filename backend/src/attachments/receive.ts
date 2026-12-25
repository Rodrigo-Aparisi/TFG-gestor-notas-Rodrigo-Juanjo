import { Request } from 'express';
import { AttachmentError } from './repository';

export const MAX_IMAGE_BYTES = 10_485_760;
const RECEIVE_MS = 30_000;
type Done = (error: unknown, bytes?: Buffer) => void;

/** Una imagen que tarda demasiado, o que se corta a medias, no deja la reserva cogida. */
export const receiveImage = (req: Request, read: (done: Done) => void) =>
  new Promise<Buffer>((resolve, reject) => {
    const cut = () => new AttachmentError('ATTACHMENT_TEMPORARY', 503);
    // Si se cortó antes de llegar aquí, ya no avisará nadie.
    if (req.destroyed && !req.readableEnded) {
      reject(cut());
      return;
    }
    const timer = setTimeout(() => {
      req.destroy();
      reject(cut());
    }, RECEIVE_MS);
    const aborted = () => {
      clearTimeout(timer);
      reject(cut());
    };
    req.once('aborted', aborted);
    read((error, bytes) => {
      clearTimeout(timer);
      req.off('aborted', aborted);
      if (error) {
        reject(error);
      } else if (!bytes?.length) {
        reject(new AttachmentError('ATTACHMENT_FORMAT'));
      } else {
        resolve(bytes);
      }
    });
  });

/** El cuerpo de la petición es la imagen, sin nada alrededor. */
export const receiveRawImage = (req: Request) =>
  receiveImage(req, done => {
    const tooBig = () => new AttachmentError('ATTACHMENT_LIMIT', 413);
    if (Number(req.headers['content-length']) > MAX_IMAGE_BYTES) {
      done(tooBig());
      return;
    }
    const parts: Buffer[] = [];
    let size = 0;
    const more = (part: Buffer) => {
      size += part.length;
      if (size <= MAX_IMAGE_BYTES) {
        parts.push(part);
        return;
      }
      parts.length = 0;
      req.off('data', more).off('end', end);
      done(tooBig());
    };
    const end = () => done(null, Buffer.concat(parts));
    req.on('data', more).once('end', end);
  });
