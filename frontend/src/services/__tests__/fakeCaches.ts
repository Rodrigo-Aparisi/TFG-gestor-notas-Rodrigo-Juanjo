/** `caches` en memoria: jsdom no lo trae. Guarda el contenido, así que se puede leer varias veces. */
export function fakeCaches() {
  const stores = new Map<string, Map<string, { body: Blob | string; type: string }>>();
  const full = (key: string) => new URL(key, window.location.origin).href;
  return {
    async open(name: string) {
      if (!stores.has(name)) stores.set(name, new Map());
      const store = stores.get(name)!;
      return {
        put: async (key: string, response: Response) => {
          const type = response.headers.get('Content-Type') ?? '';
          const body = type.startsWith('image/') ? await response.blob() : await response.text();
          store.set(full(key), { body, type });
        },
        match: async (key: string) => {
          const found = store.get(full(key));
          if (!found) return undefined;
          const { body, type } = found;
          return {
            json: async () => JSON.parse(body as string),
            blob: async () => new Blob([body], { type }),
          };
        },
        delete: async (key: string) => store.delete(full(key)),
        keys: async () => [...store.keys()].map(url => ({ url })),
      };
    },
    has: async (name: string) => stores.has(name),
    delete: async (name: string) => stores.delete(name),
  };
}

/** Lo que deja el worker cuando otra app comparte algo. */
export async function share(
  id: string,
  { photos = [], ...record }: { photos?: Blob[] } & Record<string, unknown>
) {
  const cache = await caches.open('olympus-shared');
  for (const [index, photo] of photos.entries())
    await cache.put(
      `/shared/${id}/${index}`,
      new Response(photo, { headers: { 'Content-Type': 'image/png' } })
    );
  const text = { title: '', text: '', url: '' };
  await cache.put(
    `/shared/${id}`,
    new Response(JSON.stringify({ id, at: Date.now(), photos: photos.length, ...text, ...record }))
  );
}
