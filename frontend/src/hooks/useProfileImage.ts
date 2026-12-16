import { useState, useEffect, useCallback, useRef } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { getFullImageUrl } from '../utils/imageHelpers';
import { tokenStore } from '../services/tokenStore';
import { trackPrivateImage } from '../utils/privateMedia';
export function useProfileImage() {
  const { user, loading } = useAuth();
  const userId = user?.id;
  const [profileImageUrl, setProfileImageUrl] = useState<string | null>(null);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [imageError, setImageError] = useState(false);
  const owner = useRef<string>();
  const active = useRef<HTMLImageElement>();
  const dispose = useRef<() => void>();
  const clear = useCallback(() => {
    dispose.current?.();
    dispose.current = undefined;
    active.current = undefined;
    owner.current = undefined;
    setProfileImageUrl(null);
    setImageLoaded(false);
    setImageError(false);
  }, []);
  const loadImage = useCallback(
    (path: string) => {
      clear();
      if (loading || !userId) return;
      const epoch = tokenStore.epoch();
      const image = new Image();
      active.current = image;
      owner.current = userId;
      dispose.current = trackPrivateImage(image);
      const valid = () => epoch === tokenStore.epoch() && active.current === image;
      image.onload = () => {
        if (valid()) {
          setImageLoaded(true);
          setImageError(false);
        }
      };
      image.onerror = () => {
        if (valid()) {
          setImageLoaded(false);
          setImageError(true);
        }
      };
      const url = getFullImageUrl(path);
      setProfileImageUrl(url);
      image.src = url;
    },
    [clear, loading, userId]
  );
  useEffect(() => tokenStore.subscribeClose(clear), [clear]);
  useEffect(() => {
    if (!loading && user?.profile_image) loadImage(user.profile_image);
    else clear();
    return () => {
      dispose.current?.();
      active.current = undefined;
    };
  }, [loading, user?.profile_image, loadImage, clear]);
  const refreshProfileImage = useCallback(
    (newPath?: string) => {
      const path = newPath ?? user?.profile_image;
      if (path) loadImage(path);
    },
    [user?.profile_image, loadImage]
  );
  return {
    profileImageUrl: !loading && owner.current === userId ? profileImageUrl : null,
    imageLoaded,
    imageError,
    setImageError,
    setImageLoaded,
    refreshProfileImage,
  };
}
