import { nextTick, onMounted, ref, resolveComponent } from 'vue';
import type { CoreConfig } from '../spa_types/core';
import type { AdminForthComponentDeclaration, AdminForthComponentDeclarationFull, ValidationObject } from '../types/Common.js';
import router from "../router";
import { useCoreStore } from '../stores/core';
import { useUserStore } from '../stores/user';
import { useToastStore } from '../stores/toast';
import { useModalStore } from '../stores/modal';
import adminforth, { useAdminforth } from '../adminforth';
import debounce from 'debounce';
import type { AdminForthActionFront, AdminForthResourceColumnInputCommon, AdminForthResourceFrontend, Predicate } from '@/types/Common';
import { i18nInstance } from '../i18n'
import { useI18n } from 'vue-i18n';
import { onBeforeRouteLeave } from 'vue-router';
import { reconnect } from '@/websocket';
import { ADMINFORTH_CLIENT_ID_HEADER, getAdminForthClientId } from './clientId';
import { sessionSurvives401 } from './session';
import { goBackOrToList } from './navigation';



const LS_LANG_KEY = `afLanguage`;
const MAX_CONSECUTIVE_EMPTY_RESULTS = 2;
const ITEMS_PER_PAGE_LIMIT = 100;
const AUTOLOGIN_QUERY_PARAM = 'autologin';
const START_OAUTH_QUERY_PARAM = 'start_oauth';

export function getAutologinCredentials(autologin: unknown): { username: string, password: string } | null {
  if (typeof autologin !== 'string') {
    return null;
  }

  const separatorIndex = autologin.indexOf(':');
  if (separatorIndex === -1) {
    return null;
  }

  return {
    username: autologin.slice(0, separatorIndex),
    password: autologin.slice(separatorIndex + 1),
  };
}

function buildLoginRedirectQuery() {
  const { path, query } = router.currentRoute.value;
  const nextQuery = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(query)) {
    if (key === AUTOLOGIN_QUERY_PARAM || rawValue == null) {
      continue;
    }

    if (Array.isArray(rawValue)) {
      rawValue.forEach((value) => {
        if (value != null) {
          nextQuery.append(key, value);
        }
      });
      continue;
    }

    nextQuery.set(key, rawValue);
  }

  const next = nextQuery.size > 0 ? `${path}?${nextQuery.toString()}` : path;
  const autologin = typeof query[AUTOLOGIN_QUERY_PARAM] === 'string'
    ? query[AUTOLOGIN_QUERY_PARAM]
    : undefined;

  return {
    next,
    autologin,
  };
}

async function tryAutologin(autologin: string): Promise<boolean> {
  const credentials = getAutologinCredentials(autologin);
  if (!credentials) {
    return false;
  }

  const response = await fetch(`${import.meta.env.VITE_ADMINFORTH_PUBLIC_PATH || ''}/adminapi/v1/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'accept-language': localStorage.getItem(LS_LANG_KEY) || 'en',
    },
    body: JSON.stringify({
      username: credentials.username,
      password: credentials.password,
      rememberMe: false,
    }),
  });

  const loginResponse = await response.json();
  if (loginResponse?.error) {
    return false;
  }

  const userStore = useUserStore();
  const coreStore = useCoreStore();
  userStore.authorize();
  reconnect();
  // its own redirect would wait for the one that runs this login
  const resp = await coreStore.fetchConfig({ redirectToLoginIfNotLoggedIn: false });
  if (resp && !resp.loggedIn) {
    userStore.unauthorize();
    return false;
  }
  return !!coreStore.adminUser;
}

let loginRedirect: Promise<void> | null = null;

/** @returns false when the session turned out to be alive and nothing was signed out. */
export async function handleNotAuthorized(): Promise<boolean> {
  // one 401 during a restart must not throw away a session the server still honours
  if (await sessionSurvives401()) {
    return false;
  }
  useUserStore().unauthorize();
  // calls that fail together share one redirect, a second one would cancel the first while a form asks about unsaved text
  loginRedirect ??= redirectToLogin().finally(() => { loginRedirect = null; });
  await loginRedirect;
  // the layout depends on the admin user, so a reset before the navigation would destroy the form
  if (router.currentRoute.value.name === 'login') {
    useCoreStore().resetAdminUser();
  }
  return true;
}

export async function redirectToLogin() {
  const currentPath = router.currentRoute.value.path;
  const homeRoute = router.getRoutes().find(route => route.name === 'home');
  const homePagePath = (homeRoute?.redirect as string) || '/';
  const { next, autologin } = buildLoginRedirectQuery();

  if (autologin && await tryAutologin(autologin)) {
    if (currentPath === '/login') await router.replace(router.currentRoute.value.query.next?.toString() || '/');
    return;
  }

  const query: Record<string, string> = {};

  if (currentPath !== '/login' && currentPath !== homePagePath) {
    query.next = next;
  }
  
  const currentQuery = router.currentRoute.value.query;

  if (currentPath === '/login' && currentQuery.next) query.next = currentQuery.next as string;

  if (START_OAUTH_QUERY_PARAM in currentQuery) {
    query[START_OAUTH_QUERY_PARAM] = (currentQuery[START_OAUTH_QUERY_PARAM] as string) ?? '';
  }

  await router.push({ name: 'login', query });
}

/** An outage fails many requests at once, the same message is shown once */
function alertRequestFailed(message: string) {
  if (!useToastStore().toasts.some((toast) => toast.message === message)) {
    adminforth.alert({ variant: 'danger', message });
  }
}

export async function callApi({path, method, body, headers, silentError = false, abortSignal}: {
  path: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH' 
  body?: any
  headers?: Record<string, string>
  silentError?: boolean
  abortSignal?: AbortSignal
}): Promise<any> {
  const t = i18nInstance?.global.t || ((s: string) => s)
  const options = {
    method,
    headers: {
      'Content-Type': 'application/json',
      'accept-language': localStorage.getItem(LS_LANG_KEY) || 'en',
      [ADMINFORTH_CLIENT_ID_HEADER]: getAdminForthClientId(),
      ...headers
    },
    body: JSON.stringify(body),
    signal: abortSignal
  };
  const fullPath = `${import.meta.env.VITE_ADMINFORTH_PUBLIC_PATH || ''}${path}`;
  try {
    const r = await fetch(fullPath, options);
    if (r.status == 401 && !path.includes('/login')) {
      // when the session survived there is no redirect coming, so the failure has to be visible
      if (!await handleNotAuthorized() && !silentError) {
        alertRequestFailed(t('Something went wrong, please try again later'));
      }
      return null;
    }
    if (r.status === 413 && !r.headers.get('content-type')?.includes('json')) {
      if (!silentError) {
        adminforth.alert({variant:'danger', message: t('The server refused the request because it holds too much data. Please make it smaller and try again'),})
      }
      return null;
    }
    return await r.json();
  } catch(e) {
    if (e instanceof DOMException && e.name === 'AbortError') {
      return null;
    }

    // if it is internal error, say to user
    if (e instanceof TypeError && e.message === 'Failed to fetch') {
      // this is a network error
      if (!silentError) {
        alertRequestFailed(t('Network error, please check your Internet connection and try again'));
      }
      return null;
    }

    if (!silentError) {
      alertRequestFailed(t('Something went wrong, please try again later'));
    }
    console.error(`error in callApi ${path}`, e);
  }
}

export async function callAdminForthApi(
  { 
    path, 
    method, 
    body=undefined, 
    headers=undefined, 
    silentError = false,
    abortSignal = undefined
  }: {
    path: string,
    method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH',
    body?: any,
    headers?: Record<string, string>,
    silentError?: boolean,
    abortSignal?: AbortSignal
}): Promise<any> {
  try {
    return callApi({path: `/adminapi/v1${path}`, method, body, headers, silentError, abortSignal} );
  } catch (e) {
    console.error('error', e);
    return { error: `Unexpected error: ${e}` };
  }
}

export function formatComponent(component: AdminForthComponentDeclaration | undefined): AdminForthComponentDeclarationFull {
  if (typeof component === 'string') {
    return { file: component, meta: {} };
  } else if (typeof component === 'object') {
    return { file: component.file, meta: component.meta };
  } else {
    return { file: '', meta: {} };
  }
}

export function getCustomComponent({ file, meta }: { file: string, meta?: any }) {
  const name = file.replace(/@/g, '').replace(/\./g, '').replace(/\//g, '');
  return resolveComponent(name);
}

export function getIcon(icon: string) {
  // icon format is "feather:icon-name". We need to get IconName in pascal case
  if (!icon.includes(':')) {
    throw new Error('Icon name should be in format "icon-set:icon-name"');
  }
  const [iconSet, iconName] = icon.split(':');
  const compName = 'Icon' + iconName.split('-').map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join('');
  return resolveComponent(compName);
}

// URLs of the files an app config references as '@/...' (SPA src) or '@@/...' (app custom folder, copied to src/custom).
// The glob is explicit: Vite turns a template in new URL(`../${path}`, import.meta.url) into a one-level glob,
// which misses files in nested folders like '@@/assets/logo.svg'.
const assetUrls = import.meta.glob<string>(
  ['../**', '!../**/*.{vue,ts,tsx,js,mjs,cjs,css,scss,sass,json,yaml,yml,md,html}'],
  { eager: true, query: '?url', import: 'default' },
);

export const loadFile = (file: string) => {
  if (file.startsWith('http')) {
    return file;
  }
  if (file.startsWith('@@/')) {
    return assetUrls[`../custom/${file.slice('@@/'.length)}`];
  }
  return assetUrls[`../${file.replace('@/', '')}`];
}


export function checkEmptyValues(value: any, viewType: 'show' | 'list' ) {
  const config: CoreConfig | {} | null = useCoreStore().config;
  let emptyFieldPlaceholder = '';
  if (config && 'emptyFieldPlaceholder' in config) {
    const efp = (config as CoreConfig).emptyFieldPlaceholder;
    if(typeof efp === 'string') {
      emptyFieldPlaceholder = efp;
    } else {
       emptyFieldPlaceholder = efp?.[viewType] || '';
    }
    if (value === null || value === undefined || value === '') {
      return emptyFieldPlaceholder;
    }
  }
  return value;
}

export function checkAcessByAllowedActions(allowedActions:any, action:any ) {
  if (!allowedActions) {
    console.warn('allowedActions not set');
    return;
  }
  if(allowedActions[action] === false) {
    console.warn(`Action ${action} is not allowed`);
    // going back over a full page load would lose the message about the refusal
    if (window.history.state?.back) {
      goBackOrToList();
    } else {
      router.replace({ name: 'resource-list', params: { resourceId: router.currentRoute.value.params.resourceId } });
    }
  }
}

export function applyRegexValidation(value: any, validation: ValidationObject[] | undefined) {

  if ( validation?.length ) {
    const validationArray = validation;
    for (let i = 0; i < validationArray.length; i++) {
      const regExpPattern = validationArray[i].regExp;
      if (regExpPattern) {
        let flags = '';
        if (validationArray[i].caseSensitive) {
          flags += 'i';
        }
        if (validationArray[i].multiline) {
          flags += 'm';
        }
        if (validationArray[i].global) {
          flags += 'g';
        }

        const regExp = new RegExp(regExpPattern, flags);
        if (value === undefined || value === null) {
          value = '';
        }
        let valueS = `${value}`;

        if (!regExp.test(valueS)) {
          return validationArray[i].message;
        }
      }
    }
  }
}

// currentRoute gets a new query only after the navigation, so changes made before that are collected here
let pendingQuery: Record<string, any> = {};

export function currentQuery() {
  return { ...router.currentRoute.value.query, ...pendingQuery };
}

export function setQuery(query: any) {
  const changes = pendingQuery = { ...pendingQuery, ...query };
  return router.replace({
    query: currentQuery(),
  }).finally(() => {
    if (pendingQuery === changes) {
      pendingQuery = {};
    }
  });
}

export function verySimpleHash(str: string): string {
  return `${str.split('').reduce((a, b)=>{a=((a<<5)-a)+b.charCodeAt(0);return a&a},0)}`;
}

export { humanifySize } from '../afcl/fileSize';

const PROTECT_AGAINST_XSS_MOVED = `protectAgainstXSS is no longer exported from '@/utils'. It moved to its own module, so DOMPurify is loaded only by the components which sanitize HTML and not on the first screen of every page.

Until you change the import, the HTML is shown as plain text with its tags escaped, not rendered.

In your custom component replace
  import { protectAgainstXSS } from '@/utils';
with
  import { protectAgainstXSS } from '@/utils/protectAgainstXSS';

If the same import also brings other helpers, keep them in the '@/utils' import and move only protectAgainstXSS, e.g.
  import { callApi, protectAgainstXSS } from '@/utils';
becomes
  import { callApi } from '@/utils';
  import { protectAgainstXSS } from '@/utils/protectAgainstXSS';`;

/**
 * @deprecated import it from '@/utils/protectAgainstXSS'. Re-exporting the real one here would put DOMPurify back into the
 * first screen, its module runs code when it loads. TODO next major: remove this stub.
 */
export function protectAgainstXSS(value: string): string {
  console.error(PROTECT_AGAINST_XSS_MOVED);
  // never hand the unsanitized HTML back, show it as text instead
  const el = document.createElement('div');
  el.textContent = value;
  return el.innerHTML;
}

export function isPolymorphicColumn(column: any): boolean {
  return !!(column.foreignResource?.polymorphicResources && column.foreignResource.polymorphicResources.length > 0);
}

export function handleForeignResourcePagination(
  column: any,
  items: any[],
  emptyResultsCount: number = 0,
  isSearching: boolean = false
): { hasMore: boolean; emptyResultsCount: number } {
  const isPolymorphic = isPolymorphicColumn(column);
  
  if (isPolymorphic) {
    if (isSearching) {
      return {
        hasMore: items.length > 0,
        emptyResultsCount: 0
      };
    } else {
      if (items.length === 0) {
        const newEmptyCount = emptyResultsCount + 1;
        return {
          hasMore: newEmptyCount < MAX_CONSECUTIVE_EMPTY_RESULTS, // Stop loading after 2 consecutive empty results
          emptyResultsCount: newEmptyCount
        };
      } else {
        return {
          hasMore: true,
          emptyResultsCount: 0
        };
      }
    }
  } else {
    return {
      hasMore: items.length === ITEMS_PER_PAGE_LIMIT,
      emptyResultsCount: 0
    };
  }
}

export async function loadMoreForeignOptions({
  columnName,
  searchTerm = '',
  columns,
  resourceId,
  columnOptions,
  columnLoadingState,
  columnOffsets,
  columnEmptyResultsCount
}: {
  columnName: string;
  searchTerm?: string;
  columns: any[];
  resourceId: string;
  columnOptions: any;
  columnLoadingState: any;
  columnOffsets: any;
  columnEmptyResultsCount: any;
}) {
  const column = columns?.find(c => c.name === columnName);
  if (!column || !column.foreignResource) return;
  
  const state = columnLoadingState[columnName];
  // the next page of the options shown now, they can be a search result
  searchTerm ||= state.searchTerm ?? '';
  if (state.loading || !state.hasMore) return;
  
  state.loading = true;
  const request = state.request = (state.request ?? 0) + 1;
  
  try {
    const list = await callAdminForthApi({
      method: 'POST',
      path: `/get_resource_foreign_data`,
      body: {
        resourceId,
        column: columnName,
        limit: 100,
        offset: columnOffsets[columnName],
        search: searchTerm,
      },
    });
    if (state.request !== request) return;
    
    if (!list || !Array.isArray(list.items)) {
      console.warn(`Unexpected API response for column ${columnName}:`, list);
      state.hasMore = false;
      return;
    }
    
    if (!columnOptions.value) {
      columnOptions.value = {};
    }
    if (!columnOptions.value[columnName]) {
      columnOptions.value[columnName] = [];
    }
    const existingValues = new Set(columnOptions.value[columnName].map((o: any) => o.value));
    columnOptions.value[columnName].push(...list.items.filter((o: any) => !existingValues.has(o.value)));
    
    columnOffsets[columnName] += 100;
    
    const paginationResult = handleForeignResourcePagination(
      column,
      list.items,
      columnEmptyResultsCount[columnName] || 0,
      !!searchTerm
    );
    
    columnEmptyResultsCount[columnName] = paginationResult.emptyResultsCount;
    state.hasMore = paginationResult.hasMore;
    
  } catch (error) {
    console.error('Error loading more options:', error);
  } finally {
    if (state.request === request) state.loading = false;
  }
}

export async function searchForeignOptions({
  columnName,
  searchTerm,
  columns,
  resourceId,
  columnOptions,
  columnLoadingState,
  columnOffsets,
  columnEmptyResultsCount
}: {
  columnName: string;
  searchTerm: string;
  columns: any[];
  resourceId: string;
  columnOptions: any;
  columnLoadingState: any;
  columnOffsets: any;
  columnEmptyResultsCount: any;
}) {
  const column = columns?.find(c => c.name === columnName);

  if (!column || !column.foreignResource || !column.foreignResource.searchableFields) {
    return;
  }
  
  const state = columnLoadingState[columnName];
  
  // do not skip a search while another request runs: only the answer of the last request is used
  state.loading = true;
  const request = state.request = (state.request ?? 0) + 1;
  
  try {
    const list = await callAdminForthApi({
      method: 'POST',
      path: `/get_resource_foreign_data`,
      body: {
        resourceId,
        column: columnName,
        limit: 100,
        offset: 0,
        search: searchTerm,
      },
    });
    if (state.request !== request) return;
    state.searchFailed = !Array.isArray(list?.items);
    
    if (!list || !Array.isArray(list.items)) {
      console.warn(`Unexpected API response for column ${columnName}:`, list);
      state.hasMore = false;
      return;
    }
    
    if (!columnOptions.value) {
      columnOptions.value = {};
    }
    columnOptions.value[columnName] = list.items;
    columnOffsets[columnName] = 100;
    state.searchTerm = searchTerm;
    
    const paginationResult = handleForeignResourcePagination(
      column,
      list.items,
      columnEmptyResultsCount[columnName] || 0,
      true // is searching
    );
    
    columnEmptyResultsCount[columnName] = paginationResult.emptyResultsCount;
    state.hasMore = paginationResult.hasMore;

  } catch (error) {
    console.error('Error searching options:', error);
  } finally {
    if (state.request === request) state.loading = false;
  }
}

export function createSearchInputHandlers(
  columns: any[],
  searchFunction: (columnName: string, searchTerm: string) => void,
  getDebounceMs?: (column: any) => number
) {
  if (!columns) return {};

  return columns.reduce((acc, c) => {
    if (c.foreignResource && c.foreignResource.searchableFields) {
      const debounceMs = getDebounceMs ? getDebounceMs(c) : 300;
      return {
        ...acc,
        [c.name]: debounce((searchTerm: string) => {
          searchFunction(c.name, searchTerm);
        }, debounceMs),
      };
    }
    return acc;
  }, {} as Record<string, (searchTerm: string) => void>);
}

export function checkShowIf(c: AdminForthResourceColumnInputCommon, record: Record<string, any>, allColumns: AdminForthResourceColumnInputCommon[]) {
  if (!c.showIf) return true;
  const recordCopy = { ...record };
  for (const col of allColumns) {
    if (!recordCopy[col.name]) {
      recordCopy[col.name] = null;
    }
  }
  const evaluatePredicate = (predicate: Predicate): boolean => {
    const results: boolean[] = [];

    if ("$and" in predicate) {
      results.push(predicate.$and.every(evaluatePredicate));
    }

    if ("$or" in predicate) {
      results.push(predicate.$or.some(evaluatePredicate));
    }

    const fieldEntries = Object.entries(predicate).filter(([key]) => !key.startsWith('$'));
    if (fieldEntries.length > 0) {
      const fieldResult = fieldEntries.every(([field, condition]) => {
        const recordValue = recordCopy[field];

        if (condition === undefined) {
          return true;
        }
        if (typeof condition !== "object" || condition === null) {
          return recordValue === condition;
        }

        if ("$eq" in condition) return recordValue === condition.$eq;
        if ("$not" in condition) return recordValue !== condition.$not;
        if ("$gt" in condition) return recordValue > condition.$gt;
        if ("$gte" in condition) return recordValue >= condition.$gte;
        if ("$lt" in condition) return recordValue < condition.$lt;
        if ("$lte" in condition) return recordValue <= condition.$lte;
        if ("$in" in condition) return (Array.isArray(condition.$in) && condition.$in.includes(recordValue));
        if ("$nin" in condition) return (Array.isArray(condition.$nin) && !condition.$nin.includes(recordValue));
        if ("$includes" in condition)
          return (
            Array.isArray(recordValue) &&
            recordValue.includes(condition.$includes)
          );
        if ("$nincludes" in condition)
          return (
            Array.isArray(recordValue) &&
            !recordValue.includes(condition.$nincludes)
          );

        return true;
      });
      results.push(fieldResult);
    }

    return results.every(result => result);
  };

  return evaluatePredicate(c.showIf);
}

export function btoa_function(source: string): string {
  // UTF-8 safe base64 encode: plain btoa() throws on characters outside the
  const bytes = new TextEncoder().encode(source);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function atob_function(source: string): string {
  // UTF-8 safe base64 decode, the counterpart of btoa_function above.
  const binary = atob(source);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}

export function compareOldAndNewRecord(oldRecord: Record<string, any>, newRecord: Record<string, any>): {ok: boolean, changedFields: Record<string, {oldValue: any, newValue: any}>} {
  const newKeys = Object.keys(newRecord);
  const coreStore = useCoreStore();
  const changedColumns: Record<string, { oldValue: any, newValue: any }> = {};

  for (const key of newKeys) {
    const oldValue = typeof oldRecord[key] === 'object' && oldRecord[key] !== null ? JSON.stringify(oldRecord[key]) : oldRecord[key];
    const newValue = typeof newRecord[key] === 'object' && newRecord[key] !== null ? JSON.stringify(newRecord[key]) : newRecord[key];
    if (oldValue !== newValue) {
      if (  
            ( 
              oldValue === undefined || 
              oldValue === null || 
              oldValue === '' || 
              (Array.isArray(oldValue) && oldValue.length === 0) ||
              oldValue === '[]' 
            ) 
              &&            
            ( 
              newValue === undefined || 
              newValue === null || 
              newValue === '' || 
              (Array.isArray(newValue) && newValue.length === 0) || 
              newValue === '[]'
            )
      ) {
        // console.log(`Value for key ${key} is considered equal (empty)`)
        continue;
      }

      const column = coreStore.resource?.columns.find((c) => c.name === key);
      if (column?.foreignResource) {
        if (newValue === (column.isArray?.enabled ? JSON.stringify(oldRecord[key]?.map?.((r: any) => r?.pk)) : oldRecord[key]?.pk)) {
          // console.log(`Value for key ${key} is considered equal (foreign key)`)
          continue;
        }
      }
      // console.log(`Value for key ${key} is different`, { oldValue: oldValue, newValue: newValue });
      changedColumns[key] = { oldValue, newValue };
    }
  }
  return { ok: Object.keys(changedColumns).length !== 0, changedFields: changedColumns };
}

export function generateMessageHtmlForRecordChange(changedFields: Record<string, { oldValue: any, newValue: any }>, t: ReturnType<typeof useI18n>['t']): string {
  const coreStore = useCoreStore();

  const escapeHtml = (value: any) => {
    if (value === null || value === undefined || value === '') return `<em>${t('empty')}</em>`;
    let s: string;
    if (typeof value === 'object') {
      try {
        s = JSON.stringify(value);
      } catch (e) {
        s = String(value);
      }
    } else {
      s = String(value);
    }
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
  };

  const labelClass = 'font-medium text-lightDialogHeaderText dark:text-darkDialogHeaderText';
  const items = Object.keys(changedFields || {}).map(key => {
    const column = coreStore.resource?.columns?.find((c: any) => c.name === key);
    const label = column?.label || key;
    if (column?.masked) {
      return `<li class="truncate"><strong class="${labelClass}">${escapeHtml(label)}</strong>: <em>${escapeHtml(t('changed'))}</em></li>`;
    }
    const oldV = escapeHtml(changedFields[key].oldValue);
    const newV = escapeHtml(changedFields[key].newValue);
    return `<li class="truncate"><strong class="${labelClass}">${escapeHtml(label)}</strong>: <span class="af-old-value text-lightInputIconColor dark:text-darkInputIconColor">${oldV}</span> &#8594; <span class="af-new-value">${newV}</span></li>`;
  }).join('');

  const listHtml = items ? `<ul class="flex flex-col gap-1">${items}</ul>` : '';
  return `
    <div class="flex flex-col gap-3">
      ${listHtml}
      <p class="${labelClass}">${escapeHtml(t('Are you sure you want to leave this page?'))}</p>
    </div>
  `;
}

export function getTimeAgoString(date: Date): string {
  const now = new Date();
  const diffInSeconds = Math.floor((now.getTime() - date.getTime()) / 1000);

  if (diffInSeconds < 60) {
    return `${diffInSeconds} ${diffInSeconds === 1 ? 'second' : 'seconds'} ago`;
  } else if (diffInSeconds < 3600) {
    const minutes = Math.floor(diffInSeconds / 60);
    return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  } else if (diffInSeconds < 86400) {
    const hours = Math.floor(diffInSeconds / 3600);
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`;
  } else {
    const days = Math.floor(diffInSeconds / 86400);
    return `${days} ${days === 1 ? 'day' : 'days'} ago`;
  }
}

export class leaveGuardActiveClass {
  private active = false;

  isActive() {
    return this.active;
  }

  setActive(value: boolean) {
    this.active = value;
  }
}

export async function onBeforeRouteLeaveCreateEditViewGuard(initialValues: any, record: any, checkIfWeCanLeavePage: () => boolean, leaveGuardActive: leaveGuardActiveClass, isActive: { value: boolean }): Promise<void> {
  
  const { confirm } = useAdminforth();
  const { t } = useI18n();

  onBeforeRouteLeave(async (to, from) => {
    if (!isActive.value) {
      return true;
    }

    if (checkIfWeCanLeavePage()) {
      // the record was saved while the question was open
      const modalStore = useModalStore();
      if (leaveGuardActive.isActive() && modalStore.isOpened) {
        modalStore.onAcceptFunction(true);
        modalStore.isOpened = false;
      }
      return true;
    }

    if (leaveGuardActive.isActive()) {
      return false;
    }

    leaveGuardActive.setActive(true);

    try {
      const { changedFields } = compareOldAndNewRecord(
        initialValues.value,
        record.value
      );

      const messageHtml =
        generateMessageHtmlForRecordChange(changedFields, t);

      const answer = await confirm({
        title: to.name === 'login' ? t('Your session has ended. There are unsaved changes') : t('There are unsaved changes'),
        guardMessage: to.name === 'login' ? t('To keep them, stay here, sign in in another tab and save again') : t('Your changes will not be saved'),
        messageHtml,
        yes: t('Leave without saving'),
        no: t('Stay and continue'),
        dangerous: true,
      });

      return answer;
    } finally {
      leaveGuardActive.setActive(false);
    }
  });
}

/** A page of the panel needs the base path in a new tab. Other addresses, for example the home page or a file of the main site, stay as they are. */
export function newTabUrl(url: string): string {
  if (!url.startsWith('/') || url.startsWith('//')) {
    return url;
  }
  const route = router.resolve(url);
  return 'pathMatch' in route.params || route.name === 'home' ? url : route.href;
}

export async function executeCustomAction({
  actionId,
  resourceId,
  recordId,
  extra = {},
  onSuccess,
  onError,
  setLoadingState,
}: {
  actionId: string | number | undefined,
  resourceId: string,
  recordId: string | number,
  extra?: Record<string, any>,
  onSuccess?: (data: any) => Promise<void>,
  onError?: (error: string) => void,
  setLoadingState?: (loading: boolean) => void,
}): Promise<any> {
  setLoadingState?.(true);

  try {
    const data = await callAdminForthApi({
      path: '/start_custom_action',
      method: 'POST',
      body: {
        resourceId,
        actionId,
        recordId: String(recordId),
        extra: extra || {},
      }
    });

    if (data?.redirectUrl) {
      if (data.ok && data.successMessage) {
        adminforth.alert({ message: data.successMessage, variant: 'success' });
      }
      // Check if the URL should open in a new tab
      if (data.redirectUrl.includes('target=_blank')) {
        window.open(newTabUrl(data.redirectUrl.replace('&target=_blank', '').replace('?target=_blank', '')), '_blank');
      } else {
        // Navigate within the app
        if (data.redirectUrl.startsWith('http')) {
          window.location.href = data.redirectUrl;
        } else {
          router.push(data.redirectUrl);
        }
      }
      return data;
    }

    if (data?.ok) {
      if (onSuccess) {
        await onSuccess(data);
      }
      return data;
    }

    if (data?.error) {
      if (onError) {
        onError(data.error);
      }
    }

    return data;
  } finally {
    setLoadingState?.(false);
  }
}

export async function executeCustomBulkAction({
  actionId,
  resourceId,
  recordIds,
  extra = {},
  onSuccess,
  onError,
  setLoadingState,
  confirmMessage,
  confirmDangerous,
  resource,
}: {
  actionId: string | number | undefined,
  resourceId: string,
  recordIds: (string | number)[],
  extra?: Record<string, any>,
  onSuccess?: (results: any[]) => Promise<void>,
  onError?: (error: string) => void,
  setLoadingState?: (loading: boolean) => void,
  confirmMessage?: string,
  confirmDangerous?: boolean,
  resource?: AdminForthResourceFrontend,
}): Promise<any> {
  if (!recordIds || recordIds.length === 0) {
    if (onError) {
      onError('No records selected');
    }
    return { error: 'No records selected' };
  }

  if (confirmMessage) {
    const { confirm } = useAdminforth();
    const confirmed = await confirm({
      message: confirmMessage,
      dangerous: confirmDangerous ?? false,
    });
    if (!confirmed) {
      return { cancelled: true };
    }
  }

  setLoadingState?.(true);

  try {
    const action = resource?.options?.actions?.find((a: any) => a.id === actionId) as AdminForthActionFront | undefined;

    if (action?.bulkHandler && action?.showIn?.bulkButton) {
      const result = await callAdminForthApi({
        path: '/start_custom_bulk_action',
        method: 'POST',
        body: {
          resourceId,
          actionId,
          recordIds: recordIds.map(String),
          extra: extra || {},
        }
      });

      if (result?.ok) {
        if (onSuccess) {
          await onSuccess([result]);
        }
        if (result.error) onError?.(result.error);
        return { ok: true, results: [result] };
      }

      if (result?.error) {
        if (onError) {
          onError(result.error);
        }
        return { error: result.error };
      }

      return result;
    }

    // Per-record parallel calls (legacy path)
    const results = await Promise.all(
      recordIds.map(recordId =>
        callAdminForthApi({
          path: '/start_custom_action',
          method: 'POST',
          body: {
            resourceId,
            actionId,
            recordId: String(recordId),
            extra: extra || {},
          }
        })
      )
    );
    const lastResult = results[results.length - 1];
    if (lastResult?.redirectUrl) {
      const errors = results.filter(r => r?.error).map(r => r.error).join(', ');
      if (errors) {
        onError?.(errors);
      }
      const successMessage = (results.every(r => r?.ok) && action?.bulkSuccessMessage) || (lastResult.ok && lastResult.successMessage);
      if (successMessage) {
        adminforth.alert({ message: successMessage, variant: 'success' });
      }
      if (lastResult.redirectUrl.includes('target=_blank')) {
        window.open(newTabUrl(lastResult.redirectUrl.replace('&target=_blank', '').replace('?target=_blank', '')), '_blank');
      } else {
        if (lastResult.redirectUrl.startsWith('http')) {
          window.location.href = lastResult.redirectUrl;
        } else {
          router.push(lastResult.redirectUrl);
        }
      }
      return lastResult;
    }

    const allSucceeded = results.every(r => r?.ok);
    const hasErrors = results.some(r => r?.error);

    if (allSucceeded) {
      if (onSuccess) {
        await onSuccess(results);
      }
      return { ok: true, results };
    }

    if (hasErrors) {
      const errorMessages = results.filter(r => r?.error).map(r => r.error).join(', ');
      if (onError) {
        onError(errorMessages);
      }
      return { error: errorMessages, results };
    }

    return { results };
  } finally {
    setLoadingState?.(false);
  }
}
