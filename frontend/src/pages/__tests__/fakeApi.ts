import { AxiosError, AxiosResponse, InternalAxiosRequestConfig } from 'axios';
import type { NoteTemplate } from '../../types';
import { FakeServer } from '../../services/offline/__tests__/fakeServer';

/** La API de mentira que comparten las pruebas de páginas: notas, una carpeta y recordatorios. */
export const api = {
  server: new FakeServer(),
  casa: [] as string[],
  reminders: [] as { id: string; title: string; dateTime: string; noteId: string }[],
  templates: [] as NoteTemplate[],
  /** Lo que da `GET /tasks`. */
  tasks: [] as object[],
  /** Lo que se ha marcado en ellas, y si la nota ya no es la que se leyó: no la encuentra, o sí. */
  checked: [] as Record<string, unknown>[],
  taskChanged: false,
  taskMoved: false,
  /** Lo que da `GET /reminders/pending`. */
  pending: [] as object[],
  /** La petición que debe fallar, por su método y su ruta. */
  broken: '',
  reset() {
    Object.assign(api, {
      server: new FakeServer(),
      casa: [],
      reminders: [],
      templates: [],
      tasks: [],
      checked: [],
      taskChanged: false,
      taskMoved: false,
      pending: [],
      broken: '',
    });
  },
};

/** Las rutas de la API, sobre el servidor de mentira. */
async function route({ method, url: path, data }: InternalAxiosRequestConfig): Promise<unknown> {
  const url = path!.replace(/^\//, '').split('?')[0];
  const [area, id, , last] = url.split('/');
  if (api.broken && `${method} ${url}`.startsWith(api.broken))
    throw { response: { status: 500, data: {} } };
  if (url === 'notes/upload-image') {
    const attachment = await api.server.uploadPhoto('a', data as Blob);
    return {
      attachment: {
        id: attachment,
        url: `/api/media/pending/${crypto.randomUUID()}/attachments/${attachment}`,
        type: 'image/png',
        width: 1,
        height: 1,
        size: 4,
      },
    };
  }
  const body = data ? JSON.parse(String(data)) : {};
  if (url === 'notes' && method === 'get') return { notes: await api.server.list() };
  if (url === 'notes') return api.server.create({ id: crypto.randomUUID(), ...body });
  if (url === 'notes/trash' && method === 'post')
    return api.server.trash(body.noteIds[0], body.confirmShared);
  if (area === 'notes' && url.endsWith('/restore'))
    return { note: await api.server.restore(url.split('/')[2]) };
  if (area === 'notes' && url.endsWith('/inbox'))
    return { note: await api.server.inbox(id, body.inbox) };
  if (area === 'notes' && url.endsWith('/attachments'))
    return { items: await api.server.attachPhoto(id, body.attachmentId) };
  if (area === 'notes' && url.includes('/attachments/')) {
    const row = api.server.rows.get(id)!;
    row.attachments = row.attachments!.filter(item => item.id !== last);
    row.images = row.attachments.map(item => item.url!);
    return {};
  }
  if (area === 'notes' && method === 'put') {
    // Como el de verdad: lo que no se manda se queda como estaba.
    const { title, content } = api.server.rows.get(id)!;
    return { note: await api.server.update(id, { title, content, ...body }) };
  }
  if (!api.server.online) throw new Error('Network Error');
  if (url === 'groups/add-note') {
    api.casa.push(body.noteId);
    return {};
  }
  if (area === 'groups' && method === 'delete') {
    api.casa = api.casa.filter(note => note !== last);
    return {};
  }
  if (url === 'groups') {
    const days = Array.from(api.server.rows.values()).filter(row => row.diary_day);
    return {
      groups: [
        { id: '1', name: 'Casa', color: '#336699', note_ids: [...api.casa] },
        // La crea el servidor con la primera nota del día.
        ...(days.length
          ? [
              {
                id: '9',
                name: 'Diario',
                color: '#f1c40f',
                kind: 'diary',
                note_ids: days.map(row => row.id),
              },
            ]
          : []),
      ],
    };
  }
  if (url === 'templates') return { templates: api.templates };
  if (area === 'templates') {
    const no = (status: number, code: string) => ({
      response: { status, data: { error: { code } } },
    });
    const current = api.templates.find(template => template.id === id);
    if (method === 'delete') {
      api.templates = api.templates.filter(template => template !== current);
      return { success: true };
    }
    const { version, ...text } = body;
    if (!current && version) throw no(404, 'TEMPLATE_GONE');
    if (current && current.version !== version) throw no(409, 'TEMPLATE_CHANGED');
    const template = { isDiary: false, ...text, id, version: (version ?? 0) + 1 };
    api.templates = [...api.templates.filter(item => item !== current), template];
    return { template };
  }
  if (url === 'reminders' && method === 'post') {
    const reminder = { ...body, id: 'r', createdAt: body.dateTime, updatedAt: body.dateTime };
    api.reminders.push(reminder);
    return { reminder };
  }
  if (area === 'reminders' && method === 'delete') {
    api.reminders = [];
    return { emailSent: false };
  }
  if (url === 'tasks') return { tasks: api.tasks };
  if (url === 'tasks/check') {
    api.checked.push(body);
    if (api.taskChanged)
      throw { response: { status: 409, data: { error: { code: 'TASK_CHANGED' } } } };
    return {
      version: body.version + 1,
      line: body.line,
      done: body.done,
      current: !api.taskMoved,
    };
  }
  if (url === 'reminders/pending') return { reminders: api.pending, more: false };
  if (area === 'reminders') return { reminders: [] };
  return {};
}

/** Para `axios.defaults.adapter`. */
export const adapter = async (config: InternalAxiosRequestConfig) => {
  const base = { config, statusText: '', headers: {} };
  try {
    return { ...base, status: 200, data: (await route(config)) ?? {} } as AxiosResponse;
  } catch (error) {
    const failed = error as { response?: { status: number; data: object }; note?: unknown };
    if (!failed.response) throw new AxiosError('Network Error', 'ERR_NETWORK', config);
    const response = {
      ...base,
      ...failed.response,
      data: { ...failed.response.data, note: failed.note },
    } as AxiosResponse;
    throw new AxiosError('No', 'ERR_BAD_REQUEST', config, null, response);
  }
};
