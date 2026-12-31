import { jest } from '@jest/globals';
import fs from 'fs';

const argv = process.argv;
const log = console.log;
process.argv = argv.slice(0, 2);
console.log = () => {};
const { resolveAdminforthVersionRange } = await import('../../adminforth/commands/cli.js');
process.argv = argv;
console.log = log;

afterEach(() => jest.restoreAllMocks());

test.each([
  ['4.31.3', '4.31.4', '^4.31.4'],
  ['4.31.3', '5.1.0', '^4.0.0'],
  ['5.1.0', '5.2.0', '^5.2.0'],
  ['5.1.0', '4.31.9', '^5.0.0'],
  ['0.0.0-semantic-release', '5.1.0', '^5.1.0'],
])('CLI %s with %s on npm writes %s into a new app', async (cli, latest, range) => {
  jest.spyOn(fs, 'readFileSync').mockReturnValue(JSON.stringify({ version: cli }));
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ latest })));

  expect(await resolveAdminforthVersionRange()).toBe(range);
});
