import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useKeepFresh } from '../hooks/useKeepFresh';
import { useBackOnline } from '../hooks/usePhone';
import { Proposal, proposalService } from '../services/proposals';
import { tokenStore } from '../services/tokenStore';

interface Proposals {
  /** `undefined` mientras no se sabe cuáles hay. */
  waiting?: Proposal[];
  done: Proposal[];
  failed: boolean;
  reload: () => Promise<void>;
}

const NONE: Proposal[] = [];
const ProposalsContext = createContext<Proposals>({
  done: NONE,
  failed: false,
  reload: async () => {},
});

/** Quien no tiene nada de ningún asistente no necesita preguntar a cada momento. */
const QUIET = 5 * 60_000;

/** Lo que los asistentes proponen o han hecho en la cuenta. Solo con conexión: no se guarda aquí. */
export function ProposalsProvider({
  account,
  children,
}: {
  account: string | null;
  children: React.ReactNode;
}) {
  // Con su cuenta al lado: las de otra no se enseñan ni un momento.
  const [loaded, setLoaded] = useState<{
    account: string;
    waiting: Proposal[];
    done: Proposal[];
  }>();
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const asked = useRef(0);

  const reload = useCallback(async () => {
    if (!account) return;
    const mine = ++request.current;
    const epoch = tokenStore.epoch();
    const last = () => mine === request.current && epoch === tokenStore.epoch();
    asked.current = Date.now();
    try {
      const { waiting, done } = await proposalService.list();
      if (!last()) return;
      setLoaded({ account, waiting, done });
      setFailed(false);
    } catch {
      if (last()) setFailed(true);
    }
  }, [account]);
  useEffect(() => {
    void reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);
  useBackOnline(() => void reload());

  const mine = loaded?.account === account ? loaded : undefined;
  const some = !!mine && mine.waiting.length + mine.done.length > 0;
  useKeepFresh(() => {
    if (some || Date.now() - asked.current >= QUIET) void reload();
  });

  const value = useMemo(
    () => ({ waiting: mine?.waiting, done: mine?.done ?? NONE, failed, reload }),
    [mine, failed, reload]
  );
  return <ProposalsContext.Provider value={value}>{children}</ProposalsContext.Provider>;
}

export const useProposals = () => useContext(ProposalsContext);
