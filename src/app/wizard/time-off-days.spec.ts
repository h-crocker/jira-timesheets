import { timeOffDays } from './time-off-days';

const WEEK = new Date(2026, 10, 2);
const SETTINGS = { workDays: [1, 2, 3, 4, 5] };

describe('timeOffDays', () => {
  it('lists the working days with your answers', () => {
    const days = timeOffDays(WEEK, SETTINGS, { '2026-11-03': 'morning' });
    expect(days.map((d) => d.label)).toEqual(['Mon 2', 'Tue 3', 'Wed 4', 'Thu 5', 'Fri 6']);
    expect(days[1]).toEqual({
      date: '2026-11-03',
      label: 'Tue 3',
      name: 'Tuesday',
      choice: 'morning',
    });
    expect(days[0].choice).toBe('working');
  });

  it('only shows the working days in settings', () => {
    const days = timeOffDays(WEEK, { ...SETTINGS, workDays: [1, 3] }, {});
    expect(days.map((d) => d.name)).toEqual(['Monday', 'Wednesday']);
  });
});
