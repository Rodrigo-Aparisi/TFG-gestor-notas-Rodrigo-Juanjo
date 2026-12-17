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
  deleted_at?: string | null;
}

export interface SharedNote {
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
  role?: 'admin' | 'member';
}

export interface CreateGroupNoteData {
  attachmentIds?: string[];
  attachments?: Attachment[];
  title: string;
  content: string;
  images?: string[];
}

export interface NotePosition {
  rect: DOMRect;
  columnPosition: 'left' | 'right';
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
      error?: string;
      message?: string;
    };
    status?: number;
  };
  message?: string;
}

// Helper function to extract error message
export function getErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  if (typeof error === 'object' && error !== null) {
    const apiError = error as ApiErrorResponse;
    return (
      apiError.response?.data?.error ||
      apiError.response?.data?.message ||
      apiError.message ||
      'Error desconocido'
    );
  }
  return 'Error desconocido';
}

// Settings type
export interface UserSettings {
  defaultNoteSort?: SortType;
  theme?: 'light' | 'dark';
  defaultPage?: string;
  confirmDelete?: boolean;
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
  error?: string;
}

export interface Reminder {
  id: string;
  title: string;
  description?: string;
  dateTime: Date;
  userId: string;
  statusId: number;
  statusName?: string;
  createdAt: Date;
  updatedAt: Date;
  focused?: boolean;
  hasTime: boolean;
  sendEmail?: boolean;
}

export interface NewReminder {
  title: string;
  description: string;
  date: Date;
  time: string;
  statusId?: number;
  hasTime: boolean;
  sendEmail?: boolean;
}

export interface ReminderStatus {
  id: number;
  name: string;
}

export interface ReminderRecurrence {
  id: string;
  reminder_id: string;
  frequency: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval_value: number;
  end_date?: Date;
  created_at: Date;
  updated_at: Date;
}

// Añadir interfaces para las consultas
export interface ReminderConditions {
  userId: string;
  dateTime: {
    $gte: Date;
    $lt: Date;
  };
}

// Interface para la creación de recordatorios
export interface CreateReminderData {
  title: string;
  description?: string;
  dateTime: Date;
  statusId?: number;
  hasTime: boolean;
  sendEmail?: boolean;
}

// Interface para la actualización de recordatorios (mismo contrato camelCase que el backend)
export interface UpdateReminderData {
  title: string;
  description: string;
  dateTime: string;
  statusId: number;
  hasTime: boolean;
  sendEmail?: boolean;
}

export interface EditingReminder {
  title: string;
  description: string;
  dateTime: Date;
  hasTime: boolean;
  sendEmail?: boolean;
}

export interface Group {
  id: string;
  name: string;
  color: string;
  isDefault?: boolean;
  noteIds: string[];
}

export interface GroupResponse {
  id: string | number;
  name: string;
  color: string;
  note_ids: (string | null)[];
}

export interface DraftNote {
  title: string;
  content: string;
  images: string[];
  attachments?: Attachment[];
}
