import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/tokenStore';
import { mediaPath } from '../utils/mediaDescriptor';
import { loadMediaImage } from '../utils/loadMediaImage';
function PrivateImageContent({
  src,
  alt,
  className,
  ...props
}: React.ImgHTMLAttributes<HTMLImageElement> & { src: string }) {
  const ref = useRef<HTMLImageElement>(null);
  const [state, setState] = useState<'loading' | 'loaded' | 'error'>('loading');
  useEffect(() => {
    if (!ref.current) return;
    const abort = new AbortController();
    void loadMediaImage(ref.current, src, abort.signal).then(ok => {
      if (!abort.signal.aborted) setState(ok ? 'loaded' : 'error');
    });
    return () => abort.abort();
  }, [src]);
  if (state === 'error')
    return (
      <span role="img" aria-label={alt}>
        Imagen no disponible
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
  let url = '';
  try {
    url = mediaPath(src);
  } catch {
    return null;
  }
  if (!user || loading || !tokenStore.get()) return null;
  return <PrivateImageContent {...props} src={url} key={`${epoch}:${user.id}:${url}`} />;
}
