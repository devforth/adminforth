import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import CodeInjector from '../../adminforth/modules/codeInjector';
import { renderSpaBuildingPage } from '../../adminforth/servers/startingPages';

const customComponentsDir = mkdtempSync(path.join(os.tmpdir(), 'af-starting-pages-'));

function render(customization = {}) {
  const adminforth: any = { config: { customization: { brandName: 'Test', brandNameSlug: 'test', ...customization } } };
  adminforth.codeInjector = new CodeInjector(adminforth);
  return renderSpaBuildingPage(adminforth);
}

afterAll(() => {
  rmSync(customComponentsDir, { recursive: true, force: true });
});

it('shows the page in the colors of the core', () => {
  expect(render()).toContain('--primary: #1a56db');
});

it('applies theme.css of the custom folder over the colors of the core', () => {
  writeFileSync(path.join(customComponentsDir, 'theme.css'), ':root { --primary: #b400b8; }');
  const html = render({ customComponentsDir });
  expect(html.indexOf('--primary: #b400b8')).toBeGreaterThan(html.lastIndexOf('--primary: #82acff'));
});
