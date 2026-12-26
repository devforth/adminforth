import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import CodeInjector from '../../adminforth/modules/codeInjector';

const spaBuildDir = mkdtempSync(path.join(os.tmpdir(), 'af-prepare-sources-'));

const injector = new CodeInjector({
  config: {
    customization: { brandName: 'Test', brandNameSlug: 'test', spaBuildDir, singleTheme: 'dark' },
    auth: {},
    resources: [],
  },
  activatedPlugins: [],
  menuContributionProviderIcons: [],
  getMenuWithContributions: async () => [
    { path: '/home', homepage: true, icon: 'lucide-lab:avocado' },
    { path: '/sales-2026-q1', label: 'Sales', component: '@@/Sales.vue' },
  ],
} as any);

afterAll(() => {
  rmSync(spaBuildDir, { recursive: true, force: true });
});

it('installs icon packs which only share a name prefix with the SPA ones', async () => {
  const { packages } = await injector.prepareSources();
  expect(packages).toContain('@iconify-prerendered/vue-lucide-lab');
});

it('applies singleTheme in index.html before the SPA bundle loads', async () => {
  await injector.prepareSources();
  const indexHtml = readFileSync(path.join(spaBuildDir, 'spa_tmp', 'index.html'), 'utf-8');
  const script = indexHtml.match(/<script>(document\.documentElement[^<]*)<\/script>/)?.[1];
  let dark: boolean | undefined;
  new Function('document', 'localStorage', script)(
    { documentElement: { classList: { toggle: (_: string, on: boolean) => { dark = on; } } } },
    { getItem: () => null },
  );
  expect(dark).toBe(true);
});

it('changes the sources hash when a file is only renamed, the bundle knows assets by name', async () => {
  const folder = path.join(spaBuildDir, 'hash');
  mkdirSync(folder);
  writeFileSync(path.join(folder, 'logo-old.png'), 'logo');
  const before = await injector.computeSourcesHash(folder);
  renameSync(path.join(folder, 'logo-old.png'), path.join(folder, 'logo-new.png'));

  expect(await injector.computeSourcesHash(folder)).not.toBe(before);
});

it('uses the label of a menu page as the title of the browser tab', async () => {
  await injector.prepareSources();
  const router = readFileSync(path.join(spaBuildDir, 'spa_tmp', 'src', 'router', 'index.ts'), 'utf-8');
  expect(router).toMatch(/name: '\/sales-2026-q1',[^}]*meta: {"title":"Sales"}/);
});
