import { jest } from '@jest/globals';
import fs from 'node:fs/promises';
import ts from 'typescript';

const component = new URL('../../adminforth/spa/src/components/ColumnValueInputWrapper.vue', import.meta.url);
const source = await fs.readFile(component, 'utf8');

// Vue is not installed here, so only the functions that look after the items of a list are run
function listField(items: string[]) {
  const props = {
    column: { name: 'files' },
    currentValues: { files: items } as Record<string, any>,
    setCurrentValue: (name: string, value: any) => { props.currentValues[name] = value; },
  };
  const emit = jest.fn();
  const code = ts.transpile(source.slice(source.indexOf('const itemStates'), source.lastIndexOf('</script>')));
  const functions = new Function('props', 'emit', `${code}\nreturn { itemState, reportInValidity, deleteHandler };`)(props, emit);
  const keys = () => props.currentValues.files.map((_: any, index: number) => functions.itemState(index).key);
  return { ...functions, props, emit, keys };
}

it('an item of a list keeps its key when an item before it is removed', () => {
  expect(source).toContain(':key="itemState(arrayItemIndex).key"');
  const { deleteHandler, props, keys } = listField(['a', 'b', 'c']);
  const [, b, c] = keys();

  deleteHandler(0);
  expect(props.currentValues.files).toEqual(['b', 'c']);
  expect(keys()).toEqual([b, c]);

  props.currentValues.files.push('d');
  expect(new Set(keys()).size).toBe(3);
  expect(keys().slice(0, 2)).toEqual([b, c]);
});

it('the error of a removed item goes away, the error of another item stays', () => {
  const { deleteHandler, itemState, reportInValidity, emit } = listField(['a', 'b', 'c']);
  itemState(0).inValidity = 'first';
  itemState(2).inValidity = 'last';

  deleteHandler(0);
  expect(emit).toHaveBeenLastCalledWith('update:inValidity', { name: 'files', value: 'last' });
  itemState(1).inValidity = false;
  reportInValidity();
  expect(emit).toHaveBeenLastCalledWith('update:inValidity', { name: 'files', value: false });
});
