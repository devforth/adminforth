import { readFileSync } from 'fs';

const css = readFileSync('../../adminforth/spa/src/theme.css', 'utf-8');
const block = (selector: string) => css.match(new RegExp(`^${selector} \\{([\\s\\S]*?)^\\}`, 'm'))![1];
const names = (text: string) => [...text.matchAll(/^\s*--([\w-]+):/gm)].map(([, name]) => name);
const colors = [...block('@theme inline').matchAll(/--color-([\w-]+): var\(--([\w-]+)\);/g)];

describe('core theme.css', () => {
  it('links every color under its own name', () => {
    expect(colors).toHaveLength(50);
    for (const [, color, variable] of colors) expect(color).toBe(variable);
  });

  it.each([':root', '\\.dark'])('%s sets every color', (selector) => {
    expect(names(block(selector))).toEqual(expect.arrayContaining(colors.map(([, color]) => color)));
  });

  // a caller passes one class for both themes, a dark: class of the component would win over it in the dark one
  it.each(['buttonStyles.ts', 'DialogPanel.vue'])('%s has no dark colors which a passed class cannot override', (file) => {
    expect(readFileSync(`../../adminforth/spa/src/afcl/${file}`, 'utf-8')).not.toMatch(/dark:(text|bg|border)-/);
  });

  // without merging, the order of the classes in the CSS decides which one wins, not the caller
  it.each([['Select.vue', 'classesForInput'], ['Input.vue', '$attrs.class'], ['Textarea.vue', '$attrs.class']])('%s merges %s over its own classes', (file, passed) => {
    expect(readFileSync(`../../adminforth/spa/src/afcl/${file}`, 'utf-8').match(/:class="mergeClasses\(([^"]*)\)"/)?.[1]).toContain(passed);
  });
});
