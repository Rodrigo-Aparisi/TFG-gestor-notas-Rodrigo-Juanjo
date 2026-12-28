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
import { MyProposal, Proposal, proposalService } from '../services/proposals';
import { tokenStore } from '../services/tokenStore';

interface Proposals {
  /** `undefined` mientras no se sabe cuáles hay. */
  waiting?: Proposal[];
  done: Proposal[];
  /** Las que he hecho yo en notas de otros. `undefined` mientras no se sabe. */
  mine?: MyProposal[];
  /** Lo que llevo escrito sin enviar, por nota: sigue ahí al salir de ella con "atrás" y volver. */
  writing: Map<string, unknown>;
  failed: boolean;
  reload: () => Promise<void>;
}

const NONE: Proposal[] = [];
const ProposalsContext = createContext<Proposals>({
  done: NONE,
  writing: new Map(),
  failed: false,
  reload: async () => {},
});

/** Quien no tiene ninguna propuesta no necesita preguntar a cada momento. */
const QUIET = 5 * 60_000;

/** Lo que se propone o se ha hecho en la cuenta, y lo que ella propone a otros. Solo con conexión: no se guarda aquí. */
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
    mine: MyProposal[];
  }>();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- lo escrito, de cada cuenta por su lado
  const writing = useMemo(() => new Map<string, unknown>(), [account]);
  const [failed, setFailed] = useState(false);
  const request = useRef(0);
  const asked = useRef(0);

  const reload = useCallback(async () => {
    if (!account) return;
    const turn = ++request.current;
    const epoch = tokenStore.epoch();
    const last = () => turn === request.current && epoch === tokenStore.epoch();
    asked.current = Date.now();
    try {
      const [{ waiting, done }, mine] = await Promise.all([
        proposalService.list(),
        proposalService.mine(),
      ]);
      if (!last()) return;
      setLoaded({ account, waiting, done, mine });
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

  const here = loaded?.account === account ? loaded : undefined;
  const some = !!here && here.waiting.length + here.done.length + here.mine.length > 0;
  useKeepFresh(() => {
    if (some || Date.now() - asked.current >= QUIET) void reload();
  });

  const value = useMemo(
    () => ({
      waiting: here?.waiting,
      done: here?.done ?? NONE,
      mine: here?.mine,
      writing,
      failed,
      reload,
    }),
    [here, writing, failed, reload]
  );
  return <ProposalsContext.Provider value={value}>{children}</ProposalsContext.Provider>;
}

export const useProposals = () => useContext(ProposalsContext);
