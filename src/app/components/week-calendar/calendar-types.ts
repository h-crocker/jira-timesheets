export type CalendarKind =
  'logged' | 'leave' | 'meeting' | 'general' | 'ticket' | 'review' | 'none';

export interface CalendarItem {
  id: string;
  issueKey: string;
  title: string;
  start: Date;
  end: Date;
  kind: CalendarKind;
  state?: 'new' | 'edited' | 'deleted';
  /** Dashed border for estimated blocks. */
  estimated?: boolean;
  /** Can be dragged, resized and deleted. */
  editable?: boolean;
}
