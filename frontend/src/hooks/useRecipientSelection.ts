import { useCallback, useEffect, useRef, useState } from 'react';
import { noteService, Recipient } from '../services/api';
import { getRequestErrorMessage } from '../utils/errorMessages';
type Scoped = { scope: string; user: Recipient };
export function useRecipientSelection(groupId?: string, context = '') {
  const scope = (groupId || '') + ':' + context;
  const [text, setText] = useState('');
  const [candidateState, setCandidate] = useState<Scoped | null>(null);
  const [selectedState, setSelected] = useState<Scoped | null>(null);
  const [notFoundScope, setNotFoundScope] = useState<string | null>(null);
  const [error, setError] = useState('');
  const generation = useRef(0);
  const request = useRef<AbortController | null>(null);
  const cache = useRef<{ scope: string; query: string; user: Recipient | null } | null>(null);
  const selected = selectedState?.scope === scope ? selectedState.user : null;
  const candidate = candidateState?.scope === scope ? candidateState.user : null;
  const change = useCallback((value: string) => {
    generation.current++;
    request.current?.abort();
    setText(value);
    setCandidate(null);
    setSelected(null);
    setNotFoundScope(null);
    setError('');
  }, []);
  useEffect(() => {
    change('');
    cache.current = null;
  }, [scope, change]);
  useEffect(() => {
    const epoch = ++generation.current;
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const query = text.replace(/^ +| +$/g, '');
    if (selected || !/^[A-Za-z0-9_-]{3,50}$/.test(query)) return () => controller.abort();
    const current = () => epoch === generation.current && !controller.signal.aborted;
    const accept = (user: Recipient | null) => {
      if (!current()) return;
      cache.current = { scope, query, user };
      setCandidate(user ? { scope, user } : null);
      setNotFoundScope(user ? null : scope);
    };
    const timer = setTimeout(() => {
      if (cache.current?.scope === scope && cache.current.query === query) {
        accept(cache.current.user);
        return;
      }
      const pending = groupId
        ? noteService.searchGroupUsers(groupId, query, controller.signal)
        : noteService.searchUsers(query, controller.signal);
      void pending
        .then(answer => accept(answer.users[0] || null))
        .catch(reason => {
          if (current()) {
            setCandidate(null);
            setError(getRequestErrorMessage(reason, 'No se pudo buscar. Inténtalo más tarde.'));
          }
        });
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, scope, groupId, selected]);
  const select = () => {
    if (!candidate) return;
    generation.current++;
    request.current?.abort();
    setSelected({ scope, user: candidate });
    setText(candidate.username);
    setCandidate(null);
  };
  return {
    text,
    change,
    candidate,
    select,
    selected,
    notFound: notFoundScope === scope,
    error,
    reset: () => change(''),
  };
}
