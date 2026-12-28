import type { RepeatFrequency, RepeatRule } from '../components/Reminders/repeat';
import { getFriendlyErrorMessage } from '../utils/errorMessages';
import type { Attachment } from '../services/attachments';
export interface User {
  profile_attachment?: Attachment | null;
  id: string;
  username: string;
  email: string;
  password?: string;
  profile_image?: string;
  created_at: Date;
  updated_at: Date;
}

export interface Note {
  version?: number;
  attachments?: Attachment[];
  id: string;
  title: string;
  content: string;
  user_id: string;
  is_pinned: boolean;
  is_marked: boolean;
  color: string | null;
  created_at: string;
  updated_at: string;
  images: string[];
  is_deleted?: boolean;
  /** Se guardó deprisa y espera en la bandeja a que se ordene. */
  inbox?: boolean;
  /** El día del que es la nota, 'AAAA-MM-DD'. */
  diary_day?: string | null;
  deleted_at?: string | null;
}

export interface SharedNote {
  version?: number;
  id: string;
  title: string;
  content: string | null;
  color: string | null;
  images: string[];
  shared_by: string;
  can_edit: boolean;
  include_images: boolean;
  created_at: string;
}

export interface UserGroup {
  id: string;
  name: string;
  description?: string;
  owner_id: string;
  is_owner?: boolean;
  created_at: Date;
  updated_at: Date;
  members: GroupMember[];
}

export interface GroupMember {
  id: string;
  user_id: string;
  username: string;
  profile_image?: string;
  role: 'owner' | 'admin' | 'member';
  joined_at: Date;
}

export interface GroupNote {
  /** Sube con cada guardado: así no se pisa lo que haya escrito otra persona. */
  version?: number;
  can_edit?: boolean;
  attachments?: Attachment[];
  id: string;
  title: string;
  content: string;
  user_id: string | null;
  created_by_username: string;
  group_id: string;
  is_pinned: boolean;
  is_marked: boolean;
  color: string | null;
  created_at: string;
  updated_at: string;
  images?: string[];
}

export interface CreateGroupData {
  name: string;
  description?: string;
}

export interface AddGroupMemberData {
  groupId: string;
  recipientUserId: string;
}

export interface CreateGroupNoteData {
  attachmentIds?: string[];
  attachments?: Attachment[];
  title: string;
  content: string;
  images?: string[];
}

export interface UpdateNoteData {
  title?: string;
  content?: string;
  images?: string[];
  is_pinned?: boolean;
  is_marked?: boolean;
  color?: string | null;
}

// Error types for proper error handling
export interface ApiError {
  message: string;
  status?: number;
  code?: string;
}

export interface ApiErrorResponse {
  response?: {
    data?: {
      error?: string | { message?: string; code?: string };
      message?: string;
    };
    status?: number;
  };
  message?: string;
}

// Helper function to extract error message
export function getErrorMessage(error: unknown): string {
  return getFriendlyErrorMessage(error, 'Error desconocido');
}

export type SortType = 'title' | 'date' | 'pinned';
export type SortDirection = 'asc' | 'desc';

export interface UserSortPreferences {
  sortType: SortType;
  sortDirection: SortDirection;
}

export interface SortPreferencesResponse {
  success: boolean;
  preferences?: UserSortPreferences;
  error?: string | { message?: string; code?: string };
}

export interface ReminderStep {
  id: string;
  text: string;
  done: boolean;
}

/** `statusId`: 1 pendiente, 2 completado, 3 cancelado (ya no se ofrece, pero puede haberlos). */
export interface Reminder {
  id: string;
  title: string;
  description: string | null;
  dateTime: Date;
  hasTime: boolean;
  sendEmail: boolean;
  /** Suena en los aparatos con avisos activados. */
  sendPush: boolean;
  /** Pospuesto: vuelve a avisar entonces. La fecha del recordatorio no se mueve. */
  snoozedUntil: Date | null;
  statusId: number;
  /** Con hora, minutos antes; todo el día, días antes. null: el aviso de siempre. */
  noticeBefore: number | null;
  folderId: number | null;
  noteId: string | null;
  note: { id: string; title: string | null; content: string | null; isDeleted: boolean } | null;
  steps: ReminderStep[];
  seriesId: string | null;
  /** Solo en la vez viva de la serie: la que toca. */
  repeat: RepeatRule | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface RepeatInput {
  freq: RepeatFrequency;
  every: number;
  days?: number[] | null;
  until?: string | null;
}

export interface ReminderInput {
  title: string;
  description?: string;
  dateTime: Date;
  hasTime: boolean;
  sendEmail?: boolean;
  sendPush?: boolean;
  statusId?: number;
  noticeBefore?: number | null;
  folderId?: number | null;
  noteId?: string | null;
  steps?: ReminderStep[];
  /** Sin poner: no se toca. null: deja de repetirse. */
  repeat?: RepeatInput | null;
  /** Solo al recuperar uno borrado: si su aviso ya había salido, no sale otra vez. */
  restore?: { emailSent: boolean; snoozedUntil?: Date | null };
}

type When = Pick<Reminder, 'dateTime' | 'hasTime' | 'noticeBefore'>;
/** Uno de los que cambian juntos: de estado o de fecha. */
export type BatchItem =
  | { id: string; statusId: number }
  /** `expected`: solo si sigue teniendo esta fecha. */
  | ({ id: string; expected?: When } & When);

export interface ReminderChange {
  reminder: Reminder;
  /** La vez siguiente de la serie, si el cambio la ha creado. */
  next?: Reminder;
  /** La vez siguiente que deshacer un completado ha quitado. */
  removedId?: string;
}

export interface Group {
  id: string;
  name: string;
  color: string;
  isDefault?: boolean;
  /** La de las notas del día: no se renombra, no se borra y no se elige para otras notas. */
  kind?: 'diary' | null;
  noteIds: string[];
}

export interface GroupResponse {
  id: string | number;
  name: string;
  color: string;
  kind?: 'diary' | null;
  note_ids: (string | null)[];
}

/** El recordatorio con el que nace una nota. */
export interface NoteReminder {
  title: string;
  dateTime: string;
  hasTime: boolean;
  sendEmail?: boolean;
  sendPush?: boolean;
  noticeBefore?: number | null;
}
/** Lo que una nota nueva lleva además de su texto. Solo cuenta al crearla. */
export interface NoteBirth {
  /** La nota de ese día, 'AAAA-MM-DD'. */
  diaryDay?: string;
  reminder?: NoteReminder;
}

export interface TemplateText {
  name: string;
  title: string;
  content: string;
  folderId: number | null;
  /** El recordatorio de la nota: a cuántos días de empezarla y a qué hora. */
  reminder: { days: number; time: string } | null;
  /** Cada cuánto avisa para empezarla. `day`: del 1 (lunes) al 7, o el del mes. */
  repeat: { every: 'daily' | 'weekly' | 'monthly'; day: number | null; time: string } | null;
}
export interface NoteTemplate extends TemplateText {
  id: string;
  /** La que usa la nota del día. */
  isDiary: boolean;
  /** 0: viene con la app y aún no se ha cambiado. */
  version: number;
}

export interface DraftNote {
  title: string;
  content: string;
  images: string[];
  attachments?: Attachment[];
}

/** Qué avisa a esta cuenta en sus aparatos. */
export interface PushSettings {
  reminders: boolean;
  digest: boolean;
  sharedNew: boolean;
  sharedChanged: boolean;
  tasks: boolean;
  showTitle: boolean;
}
export interface PushDevice {
  id: string;
  name: string;
  kind: string;
  /** El de esta sesión. */
  current: boolean;
  createdAt: string;
  lastUsedAt: string;
}
export interface PushAccount {
  /** null: el servidor no tiene llaves y los avisos no se ofrecen. */
  publicKey: string | null;
  settings: PushSettings | null;
  devices: PushDevice[];
}
