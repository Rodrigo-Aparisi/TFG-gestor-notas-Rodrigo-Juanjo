import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useLocked, usePhone } from '../hooks/usePhone';
import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/tokenStore';
import { phone } from '../services/offline/phone';
import { isPhotoUrl } from '../utils/localPhoto';
import { viewableUrl } from '../utils/mediaDescriptor';
import { loadMediaImage } from '../utils/loadMediaImage';
import { photoLater } from '../utils/errorMessages';
function PrivateImageContent({
  src,
  alt,
  className,
  offline,
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement> & { src: string; offline: boolean }) {
  const locked = useLocked();
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading');
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!ref.current) return;
    const abort = new AbortController();
    void loadMediaImage(ref.current, src, abort.signal).then(ok => {
      if (!abort.signal.aborted) setState(ok ? 'loaded' : 'error');
    });
    return () => abort.abort();
  }, [src, tries]);
  // Lo que no se pudo cargar sin conexión se intenta otra vez cuando vuelve.
  const was = useRef(offline);
  useEffect(() => {
    if (was.current && !offline && state === 'error') {
      setState('loading');
      setTries(count => count + 1);
    }
    was.current = offline;
  }, [offline, state]);
  if (state === 'error')
    return (
      <span role="img" aria-label={alt}>
        {offline ? photoLater(locked) : 'Imagen no disponible'}
      </span>
    );
  return (
    <img
      {...props}
      ref={ref}
      alt={alt}
      className={`${className || ''} ${state === 'loaded' ? 'loaded' : ''}`}
    />
  );
}
export function PrivateImage({ src, ...props }: React.ImgHTMLAttributes<HTMLImageElement>) {
  const { user, loading } = useAuth();
  const epoch = useSyncExternalStore(tokenStore.subscribeClose, tokenStore.epoch);
  const { mode } = usePhone();
  let url = '';
  try {
    url = viewableUrl(src);
  } catch {
    return null;
  }
  if (!user || loading) return null;
  // Sin conexión no hay sesión con el servidor, pero la imagen puede estar en el teléfono.
  const here = mode === 'on' && (isPhotoUrl(url) || url.startsWith('/api/media/notes/'));
  if (!tokenStore.get() && !here) return null;
  return (
    <PrivateImageContent
      {...props}
      src={url}
      offline={phone.offline()}
      key={`${epoch}:${user.id}:${url}`}
    />
  );
}
