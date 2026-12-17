import { useEffect, useState } from 'react';
import { useAuth } from '../contexts/AuthContext';
import { tokenStore } from '../services/tokenStore';
import { loadMediaImage } from '../utils/loadMediaImage';
export const useImageLoader = (url: string) => {
  const { user, loading } = useAuth();
  const userId = user?.id;
  const [loaded, setLoaded] = useState(false),
    [error, setError] = useState(false);
  useEffect(() => {
    setLoaded(false);
    setError(false);
    if (loading || !userId || !tokenStore.get()) return;
    const abort = new AbortController(),
      epoch = tokenStore.epoch();
    const unsubscribe = tokenStore.subscribeClose(() => {
      abort.abort();
      setLoaded(false);
      setError(false);
    });
    void loadMediaImage(new Image(), url, abort.signal).then(ok => {
      if (!abort.signal.aborted && epoch === tokenStore.epoch()) {
        setLoaded(ok);
        setError(!ok);
      }
    });
    return () => {
      unsubscribe();
      abort.abort();
    };
  }, [url, loading, userId]);
  return { loaded, error };
};
