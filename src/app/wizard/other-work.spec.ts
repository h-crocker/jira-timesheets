import {
  type OtherWork,
  type WorkFormValue,
  dayLabel,
  entryFromForm,
  formFromEntry,
  formFromRange,
  newWorkForm,
  nextWorkId,
  otherWorkRows,
  overlapMessage,
  workComment,
  workDays,
  workFormErrors,
  workInterval,
} from './other-work';

const WEEK = new Date(2026, 10, 2); // Monday 2 Nov 2026
const at = (day: number, h: number, m = 0) => new Date(2026, 10, day, h, m);

function value(extra: Partial<WorkFormValue> = {}): WorkFormValue {
  return {
    id: null,
    kind: 'Training',
    date: '2026-11-05',
    from: '16:30',
    to: '17:00',
    issueKey: 'GEN-1',
    description: '',
    ...extra,
  };
}

describe('workDays', () => {
  it('lists the working days of the week as "Thu 5"', () => {
    expect(workDays(WEEK, [1, 2, 3, 4, 5])).toEqual([
      { date: '2026-11-02', label: 'Mon 2' },
      { date: '2026-11-03', label: 'Tue 3' },
      { date: '2026-11-04', label: 'Wed 4' },
      { date: '2026-11-05', label: 'Thu 5' },
      { date: '2026-11-06', label: 'Fri 6' },
    ]);
    expect(workDays(WEEK, [2, 4]).map((d) => d.label)).toEqual(['Tue 3', 'Thu 5']);
  });
});

describe('workComment', () => {
  it('is "Kind: description", or just the kind', () => {
    expect(workComment('Training', 'Security training')).toBe('Training: Security training');
    expect(workComment('Support', '  ')).toBe('Support');
  });
});

describe('workFormErrors', () => {
  it('accepts quarter hours with To after From and a ticket', () => {
    expect(workFormErrors(value())).toEqual({ time: null, ticket: null });
  });

  it('wants To after From', () => {
    expect(workFormErrors(value({ from: '17:00', to: '17:00' })).time).toBe(
      'To must be after From.',
    );
    expect(workFormErrors(value({ from: '17:00', to: '16:00' })).time).toBe(
      'To must be after From.',
    );
  });

  it('wants both times, on the quarter hour', () => {
    expect(workFormErrors(value({ to: '' })).time).toBe('Choose a From and a To time.');
    expect(workFormErrors(value({ from: '16:20' })).time).toBe('Use quarter hours, like 09:15.');
  });

  it('wants a ticket', () => {
    expect(workFormErrors(value({ issueKey: '' })).ticket).toBe('Choose a ticket.');
    expect(workFormErrors(value({ issueKey: 'not a key' })).ticket).toBe('Choose a ticket.');
  });
});

describe('overlapMessage', () => {
  const taken = [
    { title: 'Design review', start: at(5, 11), end: at(5, 11, 30) },
    { title: 'Daily stand-up', start: at(5, 9, 30), end: at(5, 9, 45) },
  ];

  it('names the first block the work overlaps, with its times', () => {
    expect(overlapMessage({ start: at(5, 9), end: at(5, 12) }, taken)).toBe(
      'Overlaps Daily stand-up at 09:30–09:45',
    );
    expect(overlapMessage({ start: at(5, 11, 15), end: at(5, 11, 45) }, taken)).toBe(
      'Overlaps Design review at 11:00–11:30',
    );
  });

  it('is null when the work only touches other blocks', () => {
    expect(overlapMessage({ start: at(5, 9, 45), end: at(5, 11) }, taken)).toBeNull();
  });
});

describe('entries', () => {
  const entry: OtherWork = {
    id: 'w1',
    kind: 'Training',
    issueKey: 'TRAIN-3',
    start: at(4, 15).toISOString(),
    end: at(4, 16).toISOString(),
    description: 'Security training',
  };

  it('turn the form into an entry and back', () => {
    const form = value({ date: '2026-11-04', from: '15:00', to: '16:00', issueKey: 'TRAIN-3' });
    const made = entryFromForm({ ...form, description: ' Security training ' }, 'w1');
    expect(made).toEqual(entry);
    expect(formFromEntry(made)).toEqual({ ...form, id: 'w1', description: 'Security training' });
    expect(workInterval(form)).toEqual({ start: at(4, 15), end: at(4, 16) });
  });

  it('get the next free id', () => {
    expect(nextWorkId([])).toBe('w1');
    expect(nextWorkId([entry, { ...entry, id: 'w4' }])).toBe('w5');
  });

  it('are listed in time order by description, or kind', () => {
    const later = {
      ...entry,
      id: 'w2',
      start: at(5, 9).toISOString(),
      end: at(5, 9, 30).toISOString(),
      kind: 'Admin' as const,
      description: '',
    };
    expect(otherWorkRows([later, entry])).toEqual([
      { id: 'w1', title: 'Security training', time: 'Wed 15:00–16:00', issueKey: 'TRAIN-3' },
      { id: 'w2', title: 'Admin', time: 'Thu 09:00–09:30', issueKey: 'TRAIN-3' },
    ]);
  });

  it('start blank on today, or the first day offered, at the start time for 30 minutes', () => {
    const days = workDays(WEEK, [1, 2, 3, 4, 5]);
    expect(newWorkForm(days, at(5, 15), '09:00', 'GEN-1')).toEqual(
      value({ date: '2026-11-05', from: '09:00', to: '09:30' }),
    );
    expect(newWorkForm(days, at(12, 15), '08:30', 'GEN-1')).toEqual(
      value({ date: '2026-11-02', from: '08:30', to: '09:00' }),
    );
  });

  it('start from a drawn range on the general work ticket', () => {
    expect(formFromRange({ start: at(5, 16, 30), end: at(5, 17) }, 'GEN-1')).toEqual(value());
  });

  it('labels a day like design.md: "Sat 7"', () => {
    expect(dayLabel('2026-11-07')).toBe('Sat 7');
  });
});
