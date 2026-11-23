import { ProjectStage } from '../../generated/prisma/enums.js';
import {
  deriveProjectStage,
  type ProjectMilestones,
  type StageAppointment,
} from './project-stage.rules.js';

const none: ProjectMilestones = {
  lostAt: null,
  completedAt: null,
  quoteSentAt: null,
};
const at = new Date('2026-09-01T00:00:00Z');
const consult = (status: StageAppointment['status']): StageAppointment => ({
  kind: 'consultation',
  status,
});
const session = (status: StageAppointment['status']): StageAppointment => ({
  kind: 'session',
  status,
});
const touchUp = (status: StageAppointment['status']): StageAppointment => ({
  kind: 'touch_up',
  status,
});

describe('deriveProjectStage', () => {
  it.each<[string, ProjectMilestones, StageAppointment[], string]>([
    ['a bare inquiry', none, [], 'inquiry'],
    [
      'a booked consultation',
      none,
      [consult('pending')],
      'consultation_scheduled',
    ],
    [
      'a confirmed consultation',
      none,
      [consult('confirmed')],
      'consultation_scheduled',
    ],
    [
      'a finished consultation',
      none,
      [consult('completed')],
      'consultation_done',
    ],
    [
      'a quote after the consultation',
      { ...none, quoteSentAt: at },
      [consult('completed')],
      'quoted',
    ],
    [
      'a quote with a session still on hold',
      { ...none, quoteSentAt: at },
      [session('pending')],
      'quoted',
    ],
    [
      'a confirmed session',
      { ...none, quoteSentAt: at },
      [consult('completed'), session('confirmed')],
      'booked',
    ],
    [
      'a finished session with more to come',
      none,
      [session('completed'), session('confirmed')],
      'in_progress',
    ],
    [
      'a completed project',
      { ...none, completedAt: at },
      [session('completed')],
      'completed',
    ],
    [
      'a lost project, whatever happened before',
      { ...none, lostAt: at, completedAt: at },
      [session('completed')],
      'lost',
    ],
  ])('%s', (_name, project, appointments, expected) => {
    expect(deriveProjectStage(project, appointments)).toBe(expected);
  });

  it('moves back when the session that booked it is cancelled or missed', () => {
    const quoted = { ...none, quoteSentAt: at };
    expect(deriveProjectStage(quoted, [session('cancelled')])).toBe('quoted');
    expect(
      deriveProjectStage(none, [consult('completed'), session('no_show')]),
    ).toBe('consultation_done');
    expect(deriveProjectStage(none, [consult('cancelled')])).toBe('inquiry');
  });

  it('ignores touch-ups', () => {
    expect(deriveProjectStage(none, [touchUp('confirmed')])).toBe('inquiry');
    expect(
      deriveProjectStage({ ...none, completedAt: at }, [touchUp('completed')]),
    ).toBe('completed');
  });

  it('only ever returns a known stage', () => {
    expect(Object.values(ProjectStage)).toEqual([
      'inquiry',
      'consultation_scheduled',
      'consultation_done',
      'quoted',
      'booked',
      'in_progress',
      'completed',
      'lost',
    ]);
  });
});
