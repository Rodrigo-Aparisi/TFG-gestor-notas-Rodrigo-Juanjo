import { tokenStore } from '../services/tokenStore';
import { trackPrivateImage } from '../utils/privateMedia';
import { useState, useEffect } from 'react';

export const useImageLoader = (imageUrl: string) => {
  const [error, setError] = useState(false);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    setError(false);
    setLoaded(false);
    if (!imageUrl) {
      setError(true);
      return;
    }
    const epoch = tokenStore.epoch();
    const img = new Image();
    const dispose = trackPrivateImage(img);
    let active = true;
    const valid = () => active && epoch === tokenStore.epoch();
    img.onload = () => {
      if (valid()) {
        setLoaded(true);
        setError(false);
      }
    };
    img.onerror = () => {
      if (valid()) {
        setError(true);
        setLoaded(false);
      }
    };
    img.src = imageUrl.startsWith('http')
      ? imageUrl
      : `${import.meta.env.VITE_API_URL?.replace('/api', '')}${imageUrl}`;
    return () => {
      active = false;
      dispose();
    };
  }, [imageUrl]);

  return { error, loaded };
};
