import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

describe('display components', () => {
  const dirs = [
    'week-nav',
    'week-summary',
    'segmented',
    'ticket-input',
    'wizard-stepper',
    'time-off-step',
    'meetings-step',
    'work-form',
    'general-work-step',
    'ticket-work-step',
    'review-step',
    'save-dialog',
  ];

  for (const dir of dirs) {
    it(`${dir} has no dependency injection`, () => {
      const file = join(__dirname, dir, `${dir}.ts`);
      const source = readFileSync(file, 'utf8');
      expect(source).not.toMatch(/\binject\s*\(/);
      expect(source).not.toMatch(/constructor\s*\(/);
      expect(source).not.toMatch(/@Inject|@Injectable/);
      expect(source).not.toMatch(/services\//);
      expect(readdirSync(join(__dirname, dir)).some((f) => f.endsWith('.ts'))).toBe(true);
    });
  }

  // The settings dialog and the meeting form use pure helpers that live in services/ (rules.md:
  // "pure helpers next to them"), such as the meeting schedule's. They may import those, but no
  // injectable service, and they inject nothing themselves.
  for (const component of ['settings-dialog', 'meeting-form']) {
    it(`${component} has no dependency injection`, () => {
      const dir = join(__dirname, component);
      for (const name of readdirSync(dir).filter(
        (f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'),
      )) {
        const source = readFileSync(join(dir, name), 'utf8');
        expect(source, name).not.toMatch(/\binject\s*\(/);
        expect(source, name).not.toMatch(/constructor\s*\(/);
        expect(source, name).not.toMatch(/@Inject|@Injectable/);
        const imported = [...source.matchAll(/from '(\.\.\/\.\.\/services\/[^']+)'/g)].map(
          (match) => match[1],
        );
        for (const path of imported) {
          const service = readFileSync(join(dir, `${path}.ts`), 'utf8');
          expect(service, `${name} imports ${path}`).not.toMatch(/@Injectable|\binject\s*\(/);
        }
      }
    });
  }
});
