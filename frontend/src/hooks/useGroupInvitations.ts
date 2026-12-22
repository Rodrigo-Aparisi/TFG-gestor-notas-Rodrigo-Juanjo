import { useCallback, useEffect, useRef, useState } from 'react';
import toast from 'react-hot-toast';
import { groupInvitations, GroupInvitation, invitationMessage } from '../services/groupInvitations';
import { isSessionClosedError } from '../services/tokenStore';
export function useGroupInvitations(
  actor: string | undefined,
  group: string | undefined,
  manager: boolean,
  afterAccepted: () => Promise<void>
) {
  const [incoming, setIncoming] = useState<GroupInvitation[]>([]),
    [managed, setManaged] = useState<GroupInvitation[]>([]);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [revision, setRevision] = useState(0);
  const generation = useRef(0),
    working = useRef(false),
    controller = useRef<AbortController | null>(null);
  const reload = useCallback(() => setRevision(v => v + 1), []);
  useEffect(() => {
    const epoch = ++generation.current,
      c = new AbortController();
    controller.current = c;
    working.current = false;
    setBusy(false);
    setIncoming([]);
    setManaged([]);
    setError('');
    const current = () => epoch === generation.current && !c.signal.aborted;
    if (actor)
      void (async () => {
        try {
          const incoming = await groupInvitations.incoming(c.signal);
          const managed = manager && group ? await groupInvitations.managed(group, c.signal) : [];
          if (current()) {
            setIncoming(incoming);
            setManaged(managed);
          }
        } catch (e) {
          if (current() && !isSessionClosedError(e))
            setError(invitationMessage(e, 'No se pudieron cargar las invitaciones'));
        }
      })();
    return () => {
      generation.current = epoch + 1;
      c.abort();
    };
  }, [actor, group, manager, revision]);
  const perform = useCallback(
    async (id: string, action: 'accept' | 'reject' | 'revoke') => {
      if (!actor || working.current || !controller.current) return;
      const epoch = generation.current,
        signal = controller.current.signal;
      working.current = true;
      setBusy(true);
      setError('');
      try {
        if (action === 'revoke') {
          if (!manager || !group) return;
          await groupInvitations.revoke(group, id, signal);
        } else await groupInvitations.answer(id, action, signal);
        if (epoch !== generation.current || signal.aborted) return;
        const name = incoming.find(invitation => invitation.id === id)?.group_name;
        toast.success(
          action === 'accept'
            ? `Has entrado en el grupo ${name ?? ''}`.trim()
            : action === 'reject'
              ? 'Invitación rechazada'
              : 'Invitación retirada'
        );
        if (action === 'accept') await afterAccepted();
        if (epoch === generation.current && !signal.aborted) reload();
      } catch (e) {
        if (epoch === generation.current && !signal.aborted && !isSessionClosedError(e))
          setError(invitationMessage(e));
      } finally {
        if (epoch === generation.current) {
          working.current = false;
          setBusy(false);
        }
      }
    },
    [actor, group, manager, incoming, afterAccepted, reload]
  );
  return {
    incoming,
    managed,
    busy,
    error,
    reload,
    answer: (id: string, action: 'accept' | 'reject') => perform(id, action),
    revoke: (id: string) => perform(id, 'revoke'),
  };
}
