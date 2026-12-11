import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import CodeInjector from '../../adminforth/modules/codeInjector';

const spaBuildDir = mkdtempSync(path.join(os.tmpdir(), 'af-prepare-sources-'));

const injector = new CodeInjector({
  config: {
    customization: { brandName: 'Test', brandNameSlug: 'test', spaBuildDir },
    auth: {},
    resources: [],
  },
  activatedPlugins: [],
  menuContributionProviderIcons: [],
  getMenuWithContributions: async () => [{ path: '/home', homepage: true, icon: 'lucide-lab:avocado' }],
} as any);

afterAll(() => {
  rmSync(spaBuildDir, { recursive: true, force: true });
});

it('installs icon packs which only share a name prefix with the SPA ones', async () => {
  const { packages } = await injector.prepareSources();
  expect(packages).toContain('@iconify-prerendered/vue-lucide-lab');
});
