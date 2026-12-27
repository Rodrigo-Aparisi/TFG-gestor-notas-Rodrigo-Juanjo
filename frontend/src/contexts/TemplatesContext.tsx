import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useBackOnline } from '../hooks/usePhone';
import { templateService } from '../services/api';
import { cached, phone } from '../services/offline/phone';
import { tokenStore } from '../services/tokenStore';
import type { NoteTemplate, TemplateText } from '../types';

interface Templates {
  /** `undefined` mientras no se sabe cuáles hay. */
  templates?: NoteTemplate[];
  failed: boolean;
  reload: () => Promise<void>;
  /** Guarda una, nueva o ya existente. Si no se puede, falla con el error del servidor. */
  save: (template: NoteTemplate, text: TemplateText) => Promise<NoteTemplate>;
  remove: (id: string) => Promise<void>;
}

const TemplatesContext = createContext<Templates | undefined>(undefined);

/** Las plantillas de la cuenta. Usarlas funciona sin conexión; cambiarlas, no. */
export function TemplatesProvider({
  account,
  children,
}: {
  account: string | null;
  children: React.ReactNode;
}) {
  // Con su cuenta al lado: las de otra no se enseñan ni un momento.
  const [loaded, setLoaded] = useState<{ account: string; templates: NoteTemplate[] }>();
  const [failed, setFailed] = useState(false);
  // Un cambio guardado mientras se piden: lo pedido puede ser de antes.
  const changes = useRef(0);
  const request = useRef(0);

  const reload = useCallback(async () => {
    if (!account) return;
    const mine = ++request.current;
    const epoch = tokenStore.epoch();
    const last = () => mine === request.current && epoch === tokenStore.epoch();
    for (;;) {
      const before = changes.current;
      try {
        // Una lista pedida antes de un cambio no llega tampoco a la copia del teléfono.
        const { templates } = await cached('templates', async () => {
          for (;;) {
            const asked = changes.current;
            const list = await templateService.list();
            if (asked === changes.current) return list;
          }
        });
        if (!last()) return;
        if (before !== changes.current) continue;
        setLoaded({ account, templates });
        setFailed(false);
      } catch {
        if (last()) setFailed(true);
      }
      return;
    }
  }, [account]);
  useEffect(() => {
    void reload();
    return () => {
      request.current += 1;
    };
  }, [reload]);
  useBackOnline(() => void reload());

  const change = useCallback(
    async (next: (templates: NoteTemplate[]) => NoteTemplate[]) => {
      changes.current += 1;
      setLoaded(now =>
        now?.account === account ? { ...now, templates: next(now.templates) } : now
      );
      // Y en la copia del teléfono, por si lo siguiente es abrirlas sin conexión.
      try {
        const { store } = await phone.ready();
        if (!store?.isOpen || store.account !== account) return;
        const saved = await store.get<{ templates: NoteTemplate[] }>('templates');
        if (saved) await store.set('templates', { ...saved, templates: next(saved.templates) });
      } catch {
        // Está guardado en el servidor; la copia se pondrá al día al volver a pedirlas.
      }
    },
    [account]
  );
  const save = useCallback<Templates['save']>(
    async ({ id, isDiary, version }, text) => {
      const saved = await templateService.save(id || crypto.randomUUID(), {
        ...text,
        ...(isDiary && { isDiary }),
        ...(version && { version }),
      });
      await change(templates => {
        const others = templates.filter(template => template.id !== saved.id);
        return [...others, saved].sort(
          (a, b) => Number(b.isDiary) - Number(a.isDiary) || a.name.localeCompare(b.name, 'es')
        );
      });
      return saved;
    },
    [change]
  );
  const remove = useCallback<Templates['remove']>(
    async id => {
      await templateService.remove(id);
      await change(templates => templates.filter(template => template.id !== id));
    },
    [change]
  );

  const templates = loaded?.account === account ? loaded?.templates : undefined;
  const value = useMemo(
    () => ({ templates, failed, reload, save, remove }),
    [templates, failed, reload, save, remove]
  );
  return <TemplatesContext.Provider value={value}>{children}</TemplatesContext.Provider>;
}

export function useTemplates() {
  const context = useContext(TemplatesContext);
  if (!context) throw new Error('useTemplates must be used within a TemplatesProvider');
  return context;
}
