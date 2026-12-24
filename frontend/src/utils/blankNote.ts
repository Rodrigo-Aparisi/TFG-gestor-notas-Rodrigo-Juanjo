import { Note } from '../types';

/** Una nota que aún no existe en el servidor. */
export const blankNote = (id: string): Note => ({
  id,
  title: '',
  content: '',
  user_id: '',
  is_pinned: false,
  is_marked: false,
  color: null,
  created_at: '',
  updated_at: '',
  images: [],
});
