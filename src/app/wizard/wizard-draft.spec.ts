import {
  clearDraft,
  draftStorageKey,
  freshDraft,
  loadDraft,
  saveDraft,
  storedDraft,
} from './wizard-draft';

const WEEK = '2026-11-02';

describe('wizard draft', () => {
  beforeEach(() => localStorage.clear());

  it('is fresh, on step 1, when nothing is saved', () => {
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));
    expect(loadDraft(WEEK).step).toBe(1);
    expect(storedDraft(WEEK)).toBeNull();
  });

  it('saves under jira-timesheets:wizard:<weekKey> and loads it back', () => {
    const draft = {
      ...freshDraft(WEEK),
      step: 2 as const,
      timeOff: { '2026-11-06': 'afternoon' as const },
    };
    saveDraft(draft);

    expect(localStorage.getItem('jira-timesheets:wizard:2026-11-02')).not.toBeNull();
    expect(loadDraft(WEEK)).toEqual(draft);
  });

  it('gives a fresh draft for corrupt JSON', () => {
    localStorage.setItem(draftStorageKey(WEEK), '{not json');
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));
  });

  it('gives a fresh draft for another version', () => {
    localStorage.setItem(
      draftStorageKey(WEEK),
      JSON.stringify({ ...freshDraft(WEEK), version: 4, step: 3 }),
    );
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));
  });

  it('gives a fresh draft when the saved one is for another week or misshapen', () => {
    localStorage.setItem(draftStorageKey(WEEK), JSON.stringify(freshDraft('2026-11-09')));
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));

    localStorage.setItem(
      draftStorageKey(WEEK),
      JSON.stringify({ ...freshDraft(WEEK), timeOff: [] }),
    );
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));
  });

  it('gives a fresh draft for a version 1 draft, with answers no longer asked for', () => {
    localStorage.setItem(
      draftStorageKey(WEEK),
      JSON.stringify({
        ...freshDraft(WEEK),
        version: 1,
        step: 4,
        meetings: { 'event-1': { attended: true, issueKey: 'WEB-142', remember: true } },
        bursts: {},
      }),
    );
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));
    expect(storedDraft(WEEK)).toBeNull();
  });

  it('gives a fresh version 3 draft for a version 2 one', () => {
    const { untickedMeetings: _unticked, oneOffMeetings: _oneOffs, ...rest } = freshDraft(WEEK);
    localStorage.setItem(
      draftStorageKey(WEEK),
      JSON.stringify({
        ...rest,
        version: 2,
        step: 3,
        meetings: { 'event-1': { attended: true, issueKey: 'WEB-142' } },
      }),
    );
    expect(loadDraft(WEEK)).toEqual(freshDraft(WEEK));
    expect(storedDraft(WEEK)).toBeNull();
  });

  it('is version 3, with no unticked or one-off meetings', () => {
    expect(freshDraft(WEEK).version).toBe(3);
    expect(freshDraft(WEEK).untickedMeetings).toEqual([]);
    expect(freshDraft(WEEK).oneOffMeetings).toEqual([]);
  });

  it('keeps one-off meetings and unticked occurrences', () => {
    const draft = {
      ...freshDraft(WEEK),
      untickedMeetings: ['standup:2026-11-03'],
      oneOffMeetings: [
        {
          id: 'once',
          title: 'Design review',
          issueKey: 'WEB-151',
          start: '11:00',
          end: '11:30',
          repeat: { kind: 'none' as const },
          startsOn: '2026-11-05',
          endsOn: '',
        },
      ],
    };
    saveDraft(draft);
    expect(loadDraft(WEEK)).toEqual(draft);
  });

  it('gives a fresh draft when saved is not a list', () => {
    localStorage.setItem(
      draftStorageKey(WEEK),
      JSON.stringify({ ...freshDraft(WEEK), step: 4, saved: 'x' }),
    );
    expect(loadDraft(WEEK).step).toBe(1);
  });

  it('clears a week without touching others', () => {
    saveDraft(freshDraft(WEEK));
    saveDraft(freshDraft('2026-11-09'));
    clearDraft(WEEK);

    expect(storedDraft(WEEK)).toBeNull();
    expect(storedDraft('2026-11-09')).not.toBeNull();
  });
});
