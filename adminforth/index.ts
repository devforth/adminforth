import AdminForthAuth from './auth.js';
import { compositePkValues, encodeRecordId, isCompositePrimaryKey, primaryKeyColumnNames } from './modules/recordId.js';
import CodeInjector from './modules/codeInjector.js';
import ExpressServer from './servers/express.js';
import OpenApiRegistry from './servers/openapi.js';
// import FastifyServer from './servers/fastify.js';
import { ADMINFORTH_VERSION, cascadeChildrenDelete, listify, suggestIfTypo, RateLimiter, RAMLock, isProbablyUUIDColumn, convertPeriodToSeconds, hookResponseError, md5hash, applyRegexValidation, formatHugePluginError, removedInV4 } from './modules/utils.js';
import { 
  type AdminForthConfig, 
  type IAdminForth, 
  type IConfigValidator,
  type AdminForthResourceColumn,
  IOperationalResource,
  IHttpServer, 
  AdminForthResource,
  IAdminForthDataSourceConnectorBase,
  IWebSocketBroker,
  AdminForthInputConfig,
  CreateResourceRecordParams,
  UpdateResourceRecordParams,
  DeleteResourceRecordParams,
  CreateResourceRecordResult,
  UpdateResourceRecordResult,
  DeleteResourceRecordResult,
  AdminForthMenuContributionProvider,
} from './types/Back.js';
import {
  AdminForthFilterOperators,
  AdminForthDataTypes,
  AdminUser, 
  ActionCheckSource,
  type AdminForthConfigMenuItem,
  type AdminForthMenuContribution,
  type AdminForthMenuTarget,
} from './types/Common.js';

import AdminForthPlugin from './basePlugin.js';
import ConfigValidator from './modules/configValidator.js';
import AdminForthRestAPI from './modules/restApi.js';
import { rejectApiRawFilters } from './modules/filterSecurity.js';
import { interpretResource } from './modules/resourceAccess.js';
import OperationalResource from './modules/operationalResource.js';
import UserScopedResource, { type ResourceHookExecutors } from './modules/userScopedResource.js';
import SystemResource from './modules/systemResource.js';
import { validateRecordValues } from './modules/recordValidator.js';
import SocketBroker from './modules/socketBroker.js';
import { afLogger } from './modules/logger.js';
import { normalizeRecordValues } from './modules/columnValueNormalizer.js';
import { runRecordValidators } from './modules/columnValueValidator.js';
import { createRequire } from 'module';
import path from 'path';
import { pathToFileURL } from 'url';
export { afLogger } from './modules/logger.js';
export { dbLogger } from './modules/logger.js';
export { logger } from './modules/logger.js';

// exports
export * from './types/Back.js';
export * from './types/Common.js';
export * from './types/adapters/index.js';
export * from './modules/filtersTools.js';
export * from './modules/requestContext.js';
export * from './modules/utils.js';
export { interpretResource, rejectApiRawFilters };
export { AdminForthPlugin };
export { suggestIfTypo, RateLimiter, RAMLock, convertPeriodToSeconds };
export { default as AdminForthBaseConnector } from './dataConnectors/baseConnector.js';
export type { SqlDialect } from './dataConnectors/filters.js';
export { runFilterContract } from './dataConnectors/filterContract.js';
export {
  COMPOSITE_RECORD_ID_SEPARATOR,
  primaryKeyColumns,
  primaryKeyColumnNames,
  isCompositePrimaryKey,
  encodeRecordId,
  decodeRecordId,
} from './modules/recordId.js';


class AdminForth implements IAdminForth {
  static Types = AdminForthDataTypes;

  static Utils = {
    generatePasswordHash: async (password) => {
      return await AdminForthAuth.generatePasswordHash(password);
    },

    verifyPassword: async (password, hash) => {
      return await AdminForthAuth.verifyPassword(password, hash);
    },

    applyRegexValidation(value, validation) {
      return applyRegexValidation(value, validation);
    },

    PASSWORD_VALIDATORS: {
      UP_LOW_NUM_SPECIAL: {
        regExp: '^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9])(?=.*[!@#\\$%\\^&\\*\\(\\)\\-_=\\+\\[\\]\\{\\}\\|;:\',\\.<>\\/\\?]).+$',
        message: 'Password must include at least one latin uppercase letter, one latin lowercase letter, one number, and one special character'
      },
      UP_LOW_NUM: {
        regExp: '^(?=.*[A-Z])(?=.*[a-z])(?=.*[0-9]).+$',
        message: 'Password must include at least one latin uppercase letter, one latin lowercase letter, and one number'
      },
    },
    EMAIL_VALIDATOR: {
      regExp: '^[a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]{2,}$',
      message: 'Email is not valid, must be in format example@test.com',
    }

  }

  config: AdminForthConfig;
  express: ExpressServer;
  // fastify: FastifyServer;
  auth: AdminForthAuth;
  codeInjector: CodeInjector;
  openApi: OpenApiRegistry;
  connectors: {
    [dataSourceId: string]: IAdminForthDataSourceConnectorBase,
  };
  connectorClasses: any;
  runningHotReload: boolean;
  activatedPlugins: Array<AdminForthPlugin>;
  pluginsById: Record<string, AdminForthPlugin> = {};
  private menuContributions: AdminForthMenuContribution[] = [];
  private menuContributionProviders: AdminForthMenuContributionProvider[] = [];
  menuContributionProviderIcons: string[] = [];
  configValidator: IConfigValidator;
  restApi: AdminForthRestAPI;

  websocket: IWebSocketBroker;

  registerMenuContribution(contribution: AdminForthMenuContribution): void {
    this.menuContributions.push(contribution);
  }

  registerMenuContributionProvider(provider: AdminForthMenuContributionProvider, { icons = [] }: { icons?: string[] } = {}): void {
    this.menuContributionProviders.push(provider);
    this.menuContributionProviderIcons.push(...icons);
  }

  getMenuContributions(): AdminForthMenuContribution[] {
    return [...this.menuContributions];
  }

  async getMenuWithContributions(adminUser?: AdminUser, menu: AdminForthConfigMenuItem[] = this.config.menu): Promise<AdminForthConfigMenuItem[]> {
    const generateItemId = (item: AdminForthConfigMenuItem) =>
      md5hash(`menu-item-${item.label}-${item.resourceId || ''}-${item.path || ''}`);
    const matchesTarget = (item: AdminForthConfigMenuItem, target: AdminForthMenuTarget) =>
      typeof target === 'string'
        ? item.itemId === target
        : (target.itemId !== undefined && item.itemId === target.itemId)
          || (target.resourceId !== undefined && item.resourceId === target.resourceId)
          || (target.path !== undefined && item.path === target.path);

    const resolvedMenu: AdminForthConfigMenuItem[] = menu.map((item) => ({
      ...item,
      itemId: item.itemId || generateItemId(item),
      children: item.children?.map((child) => ({
        ...child,
        itemId: child.itemId || generateItemId(child),
      })),
    }));
    const usedItemIds = new Set(resolvedMenu.map((item) => item.itemId));

    const providerContributions = await Promise.all(
      this.menuContributionProviders.map(async (provider) => {
        try {
          return await provider({ adminUser, adminforth: this });
        } catch (e) {
          afLogger.error(`Error in menu contribution provider, its items are skipped: ${e?.stack ?? e}`);
          return [];
        }
      })
    );
    const contributions = [
      ...this.getMenuContributions(),
      ...providerContributions.flat(),
    ]
      .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

    for (const contribution of contributions) {
      const item = {
        ...contribution.item,
        itemId: contribution.item.itemId || generateItemId(contribution.item),
      };
      if (usedItemIds.has(item.itemId)) {
        throw new Error(`Menu contribution itemId "${item.itemId}" already exists in menu`);
      }
      usedItemIds.add(item.itemId);

      const placement = contribution.placement;
      if (placement && 'position' in placement && placement.position === 'first') {
        resolvedMenu.unshift(item);
      } else if (placement && 'before' in placement) {
        const targetIndex = resolvedMenu.findIndex((menuItem) => matchesTarget(menuItem, placement.before));
        resolvedMenu.splice(targetIndex === -1 ? resolvedMenu.length : targetIndex, 0, item);
      } else if (placement && 'after' in placement) {
        const targetIndex = resolvedMenu.findIndex((menuItem) => matchesTarget(menuItem, placement.after));
        resolvedMenu.splice(targetIndex === -1 ? resolvedMenu.length : targetIndex + 1, 0, item);
      } else {
        resolvedMenu.push(item);
      }
    }

    return resolvedMenu;
  }

  async refreshMenu(adminUser: AdminUser) {
    this.websocket.publish(`/opentopic/refresh-menu/${adminUser.pk}`, {});
  }

  async refreshMenuBadge(menuItemId: string, adminUser: AdminUser) {
    const menu = await this.getMenuWithContributions(adminUser);
    const menuItem = menu.find((item) => item.itemId === menuItemId)
      || menu.flatMap((item) => item.children || []).find((item) => item.itemId === menuItemId);
    if (!menuItem) {
      afLogger.error(`Cannot refresh badge for menu item with id "${menuItemId}" because it was not found in menu`);
      return;
    }
    if (!menuItem.badge) {
      afLogger.error(`Cannot refresh badge for menu item with id "${menuItemId}" because it does not have badge function in menu`);
      return;
    }
    const badgeValue = typeof menuItem.badge === 'function' ? await menuItem.badge(adminUser, this) : menuItem.badge;
    this.websocket.publish(`/opentopic/update-menu-badge/${menuItemId}`, { badge: badgeValue });
  }

  operationalResources: {
    [resourceId: string]: IOperationalResource,
  }

  statuses: {
    dbDiscover: 'running' | 'done',
  }

  constructor(config: AdminForthInputConfig) {
    afLogger.trace('🔧 AdminForth constructor started');
    
    if (global.adminforth) {
      throw new Error('AdminForth instance already created in this process. '+
        'If you want to use multiple instances, consider using different process for each instance');
    }
    
    afLogger.trace('🔧 Creating CodeInjector...');
    this.codeInjector = new CodeInjector(this);
    afLogger.trace('🔧 CodeInjector created');
    
    afLogger.trace('🔧 Creating ConfigValidator...');
    this.configValidator = new ConfigValidator(this, config);
    afLogger.trace('🔧 ConfigValidator created');
    
    afLogger.trace('🔧 Creating AdminForthRestAPI...');
    this.restApi = new AdminForthRestAPI(this);
    afLogger.trace('🔧 AdminForthRestAPI created');

    afLogger.trace('🔧 Creating OpenApiRegistry...');
    this.openApi = new OpenApiRegistry(this);
    afLogger.trace('🔧 OpenApiRegistry created');
    
    afLogger.trace('🔧 Creating SocketBroker...');
    this.websocket = new SocketBroker(this);
    afLogger.trace('🔧 SocketBroker created');
    
    this.activatedPlugins = [];
    
    afLogger.trace('🔧 Validating config...');
    this.configValidator.validateConfig();
    afLogger.trace('🔧 Config validated');
    
    afLogger.trace('🔧 Activating plugins...');
    this.activatePlugins();
    afLogger.trace('🔧 Plugins activated');

    afLogger.trace('🔧 Validating after plugin activation...');
    this.configValidator.validateAfterPluginsActivation();
    afLogger.trace('🔧 Config validated');

    afLogger.trace('🔧 Creating ExpressServer...');
    this.express = new ExpressServer(this);
    afLogger.trace('🔧 ExpressServer created');
    
    // this.fastify = new FastifyServer(this);
    afLogger.trace('🔧 Creating AdminForthAuth...');
    this.auth = new AdminForthAuth(this);
    afLogger.trace('🔧 AdminForthAuth created');
    
    this.connectors = {};
    this.statuses = {
      dbDiscover: 'running',
    };

    afLogger.info(`${this.formatAdminForth()} v${ADMINFORTH_VERSION} initializing...`);
    afLogger.trace('🔧 About to set global.adminforth...');
    global.adminforth = this;
    afLogger.trace('🔧 global.adminforth set successfully');
    afLogger.trace('🔧 AdminForth constructor completed');
  }

  formatAdminForth() {
    const NO_FORMAT='\x1b[0m'
    const F_BOLD="\x1b[1m"
    const C_AQUA="\x1b[38;5;14m"
    const C_GREY70="\x1b[38;5;249m"
    const C_GREY15="\x1b[48;5;235m"
    return `${F_BOLD}${C_GREY70}${C_GREY15} 🚀 Admin${C_AQUA}Forth ${NO_FORMAT}`
  }

  async tr(this, msg: string, category: string = 'default', lang: string = 'en', params: any): Promise<string> {
    // stub function to make a translation
    if (params) {
      for (const key in params) {
        msg = msg.replace(new RegExp(`{${key}}`, 'g'), params[key]);
      }
    }
    return msg;
  }

  activatePlugins() {
    afLogger.trace('🔌🔌🔌 Activating plugins');
    const allPluginInstances = [];
    const globalPlugins = this.config.globalPlugins || [];
    for (let resource of this.config.resources) {
      afLogger.trace(`🔌 Checking plugins for resource: ${resource.resourceId}`);
      for (let pluginInstance of resource.plugins || []) {
        afLogger.trace(`🔌 Found plugin: ${pluginInstance.constructor.name} for resource ${resource.resourceId}`);
        if (pluginInstance.pluginsScope === 'global') {
          throw new Error(formatHugePluginError(`Please move plugin ${pluginInstance.constructor.name} instance to index.ts config.globalPlugins array.
            Details: Previously adminforth had only resource-level plugins. To keep project structure clean, in recent version of adminforth we introduced globalPlugins. 
            Global plugins are installed on whole application and not only one resource (like agent, user sessions etc)
          `));
        }
        allPluginInstances.push({pi: pluginInstance, resource});
      }
    }
    allPluginInstances.push(...globalPlugins.map((pluginInstance) => ({pi: pluginInstance, resource: null})));
    afLogger.trace(`🔌 Total plugins to activate: ${allPluginInstances.length}`);
    
    let activationLoopCounter = 0;
    while (true) {
      activationLoopCounter++;
      if (activationLoopCounter > 10) {
        throw new Error('Plugin activation loop exceeded 10 iterations, possible infinite loop (some plugin tries to activate himself in a loop)');
      }
      afLogger.trace(`🔌 Plugin activation loop iteration: ${activationLoopCounter}`);
      afLogger.trace(`🔌 Activated plugins count: ${this.activatedPlugins.length}/${allPluginInstances.length}`);
      const allPluginsAreActivated = allPluginInstances.length === this.activatedPlugins.length;
      if (allPluginsAreActivated) {
        break;
      }
    
      const unactivatedPlugins = allPluginInstances.filter(({pi: pluginInstance}) => 
        !this.activatedPlugins.find((p) => p.pluginInstanceId === pluginInstance.pluginInstanceId)
      );

      afLogger.trace(`🔌 Unactivated plugins remaining: ${unactivatedPlugins.length}`);
      
      afLogger.trace(`🔌 Unactivated plugins count: ${unactivatedPlugins.length}`);

      unactivatedPlugins.sort(({pi: a}, {pi: b}) => a.activationOrder - b.activationOrder);
      afLogger.trace(`🔌 Activating plugins in order: ${unactivatedPlugins.map(({pi}) => pi.constructor.name)}`);
      unactivatedPlugins.forEach(
        ({pi: pluginInstance, resource}, index) => {
          afLogger.trace(`Activating plugin: ${pluginInstance.constructor.name}`);
          afLogger.trace(`🔌 Activating plugin ${index + 1}/${unactivatedPlugins.length}: ${pluginInstance.constructor.name} for resource ${resource ? resource.resourceId : 'global'}`);
          if (pluginInstance.pluginsScope === 'global'){
            pluginInstance.modifyGlobalConfig(this);
          } else {
            pluginInstance.modifyResourceConfig(this, resource, allPluginInstances);
          }
          afLogger.trace(`🔌 Plugin ${pluginInstance.constructor.name} modifyResourceConfig completed`);
          
          const plugin = this.activatedPlugins.find((p) => p.pluginInstanceId === pluginInstance.pluginInstanceId);
          if (plugin) {
            afLogger.trace(`Current plugin pluginInstance.pluginInstanceId ${pluginInstance.pluginInstanceId}`);
            
            throw new Error(`Attempt to activate Plugin ${pluginInstance.constructor.name} second time for same resource, but plugin does not support it. 
              To support multiple plugin instance pre one resource, plugin should return unique string values for each installation from instanceUniqueRepresentation`);
          }
          const pluginId = pluginInstance.pluginOptions?.id;
          if (pluginId) {
            if (this.pluginsById[pluginId]) {
              throw new Error(`Plugin with id "${pluginId}" already exists!`);
            }
            this.pluginsById[pluginId] = pluginInstance;
          }
          this.activatedPlugins.push(pluginInstance);
          afLogger.trace(`🔌 Plugin ${pluginInstance.constructor.name} activated successfully`);
        }
      );
      afLogger.trace(`🔌activated plugins: ${this.activatedPlugins.map((pi) => pi.constructor.name)}`);
    }
    afLogger.trace('🔌 All plugins activation completed');
  }

  getPluginsByClassName<T>(className: string): T[] {
    const plugins = this.activatedPlugins.filter((plugin) => plugin.className === className);
    return plugins as T[];
  }

  getPluginByClassName<T>(className: string): T {
    const plugins = this.getPluginsByClassName(className);
    if (plugins.length > 1) {
      throw new Error(`Multiple plugins with className ${className} found. Use getPluginsByClassName instead`);
    }
    if (plugins.length === 0) {
      const similar = suggestIfTypo(this.activatedPlugins.map((p) => p.className), className);
      throw new Error(`Plugin with className ${className} not found. ${similar ? `Did you mean ${similar}?` : ''}`);
    }
    return plugins[0] as T;
  }

  getPluginById<T = any>(id: string): T {
    const plugin = this.pluginsById[id];
    if (!plugin) {
      const similar = suggestIfTypo(Object.keys(this.pluginsById), id);
      throw new Error(`Plugin with id "${id}" not found.${similar ? ` Did you mean "${similar}"?` : ''}`);
      }
      return plugin as T;
    }

  validateFieldGroups(fieldGroups: {
    groupName: string;
    columns: string[];
    noTitle?: boolean;
  }[], fieldTypes: {
    [key: string]: AdminForthResourceColumn;
}): void {
    if (!fieldGroups) return;
    const allColumns = Object.keys(fieldTypes);
  
    fieldGroups.forEach((group) => {
      group.noTitle = group.noTitle ?? false;
      group.columns.forEach((col) => {
        if (!allColumns.includes(col)) {
          const similar = suggestIfTypo(allColumns, col);
          throw new Error(
            `Group '${group.groupName}' has an unknown column '${col}'. ${
              similar ? `Did you mean '${similar}'?` : ''
            }`
          );
        }
      });
    });
  }

  validateRecordValues(resource: AdminForthResource, record: any, mode: 'create' | 'edit'): string | null {
    return validateRecordValues(resource, record, mode);
  }

  async tryToImportConnector(connectorName: string, doesUserHavePnpmLock: boolean) {
    try {
      // connectors are installed by the user's app, so resolve them from the app root, not from adminforth's own location
      const userRequire = createRequire(path.join(process.cwd(), 'package.json'));
      const connectorPath = userRequire.resolve(`@adminforth/connector-${connectorName}`);
      const connectorModule = await import(pathToFileURL(connectorPath).href);
      return connectorModule.default;
    } catch (e) {
      if (e.code !== 'MODULE_NOT_FOUND') {
        throw e;
      }
      throw new Error(`
╔════════════════════════════════════════════════════════════════════════════
║                                                                            
║  ❌ CONNECTOR IMPORT ERROR                                                 
║  ──────────────────────────────────────────────────────────────────────────
║                                                                            
║  Error while importing ${connectorName} connector                                   
║                                                                            
║  💡 SOLUTION                                                               
║  Install the required package:                                             
║                                                                            
║    ${doesUserHavePnpmLock ? `pnpm add @adminforth/connector-${connectorName}` : `npm install @adminforth/connector-${connectorName}`}
║                                                                            
╚════════════════════════════════════════════════════════════════════════════
      `);
    } 
  }

  async discoverDatabases() {
    this.statuses.dbDiscover = 'running';
    const doesUserHavePnpmLock = await this.codeInjector.doesUserHasPnpmLockFile('./');
    const dataSourcesDatabasesTypes = [];
    this.config.dataSources.forEach((ds) => {
      const dbType = ds.url.split(':')[0];
      dataSourcesDatabasesTypes.push(dbType)
    });
    // db types for which user supplied own connector class in config don't need npm package to be installed
    const uniqueDbTypes = [...new Set(dataSourcesDatabasesTypes)]
      .filter((dbType) => !this.config.databaseConnectors?.[dbType]);
    let SQLiteConnector, PostgresConnector, MongoConnector, ClickhouseConnector, MysqlConnector, QdrantConnector, DuckDBConnector;
    if (uniqueDbTypes.includes('sqlite')) {
      SQLiteConnector = await this.tryToImportConnector('sqlite', doesUserHavePnpmLock);
    }
    if (uniqueDbTypes.includes('postgres') || uniqueDbTypes.includes('postgresql')) {
      PostgresConnector = await this.tryToImportConnector('postgres', doesUserHavePnpmLock);
    }
    if (uniqueDbTypes.includes('mongodb')) {
      MongoConnector = await this.tryToImportConnector('mongo', doesUserHavePnpmLock);
    }
    if (uniqueDbTypes.includes('clickhouse')) {
      ClickhouseConnector = await this.tryToImportConnector('clickhouse', doesUserHavePnpmLock);
    }
    if (uniqueDbTypes.includes('mysql')) {
      MysqlConnector = await this.tryToImportConnector('mysql', doesUserHavePnpmLock);
    }
    if (uniqueDbTypes.includes('qdrant')) {
      QdrantConnector = await this.tryToImportConnector('qdrant', doesUserHavePnpmLock);
    }
    if (uniqueDbTypes.includes('duckdb')) {
      DuckDBConnector = await this.tryToImportConnector('duckdb', doesUserHavePnpmLock);
    }

    this.connectorClasses = {
      'sqlite': SQLiteConnector,
      'postgres': PostgresConnector,
      'postgresql': PostgresConnector,
      'mongodb': MongoConnector,
      'clickhouse': ClickhouseConnector,
      'mysql': MysqlConnector,
      'qdrant': QdrantConnector,
      'duckdb': DuckDBConnector,
    };
    this.config.databaseConnectors = {
      ...this.connectorClasses,
      ...this.config.databaseConnectors,
    };
    this.config.dataSources.forEach((ds) => {
      const dbType = ds.url.split(':')[0];
      if (!this.config.databaseConnectors[dbType]) {
        throw new Error(`Database type '${dbType}' is not supported, consider using one of ${Object.keys(this.connectorClasses).join(', ')} or create your own data-source connector`);
      }
      const connector = new this.config.databaseConnectors[dbType]();
      if (ds.strictFilters && !connector.supportsStrictFilters) {
        throw new Error(`The connector of data source '${ds.id}' does not support strictFilters. Update the connector or remove strictFilters`);
      }
      if (ds.connectionRecovery !== undefined) {
        afLogger.warn(`connectionRecovery of data source '${ds.id}' is deprecated and will be removed in AdminForth v5, where the connection always recovers by itself. Remove this option`);
      }
      connector.strictFilters = ds.strictFilters;
      connector.databaseType ??= dbType;
      this.connectors[ds.id] = connector;
    });

    await Promise.all(Object.keys(this.connectors).map(async (dataSourceId) => {
      try {
        await this.connectors[dataSourceId].setupClient(
          this.config.dataSources.find((ds) => ds.id === dataSourceId).url,
          { recovery: this.config.dataSources.find((ds) => ds.id === dataSourceId).connectionRecovery !== false }
        );
      } catch (e) {
        afLogger.error(`Error while connecting to datasource '${dataSourceId}': ${e}`);
      }
    }));

    await Promise.all(this.config.resources.map(async (res) => {
      if (!this.connectors[res.dataSource]) {
        const similar = suggestIfTypo(Object.keys(this.connectors), res.dataSource);
        throw new Error(`Resource '${res.table}' refers to unknown dataSource '${res.dataSource}' ${similar 
          ? `. Did you mean '${similar}'?` : 'Available dataSources: '+Object.keys(this.connectors).join(', ')}`
        );
      }
      let fieldTypes = null;
      try {
        fieldTypes = await this.connectors[res.dataSource].discoverFields(res, this.config);
      } catch (e) {
        afLogger.error(`Error discovering fields for resource '${res.table}' (In resource '${res.resourceId}') ${e}`);
      }
      if (fieldTypes !== null && !Object.keys(fieldTypes).length) {
        throw new Error(`Table '${res.table}' (In resource '${res.resourceId}') has no fields or does not exist`);
      }
      if (fieldTypes === null) {
        afLogger.error(`⛔ DataSource ${res.dataSource} was not able to perform field discovery. It will not work properly`);
        if (process.env.NODE_ENV === 'production') {
          process.exit(1); 
        }
        return;
      }
      if (!res.columns) {
        res.columns = Object.keys(fieldTypes).map((name) => ({ name }));
      }

      // primary key set in config fully defines it, so discovered primaryKey flags are used only when config sets none
      const configDefinesPrimaryKey = res.columns.some((col) => col.primaryKey);

      const dbType = this.config.dataSources.find((ds) => ds.id === res.dataSource).url.split(':')[0];
      // MongoDB and Qdrant can hold fields that the config calls virtual
      const canFilterVirtual = listify(res.hooks?.list?.beforeDatasourceRequest as any).length
        || /^(mongodb|qdrant)$/.test(dbType) || !this.connectorClasses[dbType]; // an own connector may know how to filter by it

      res.columns.forEach((col, i) => {
        if (!fieldTypes[col.name] && !col.virtual) {
          const similar = suggestIfTypo(Object.keys(fieldTypes), col.name);
          throw new Error(`Table '${res.table}' has no column '${col.name}'. ${similar ? `Did you mean '${similar}'?` : ''}`);
        }
        // first find discovered values, but allow override
        res.columns[i] = {
          ...fieldTypes[col.name],
          ...(configDefinesPrimaryKey && { primaryKey: false }),
          ...col,
          _notNull: fieldTypes[col.name]?.required,
        };
        // SQL can not filter by a virtual column, only a list hook can replace such a filter
        if (col.virtual && col.showIn && !canFilterVirtual && !col.components?.filter && !fieldTypes[col.name]) {
          res.columns[i].showIn = { ...col.showIn, filter: false }; // columns can share one showIn object
        }
      });

      // check if primaryKey column is present
      if (!res.columns.some((col) => col.primaryKey)) {
        throw new Error(`Table '${res.table}' has no column defined or auto-discovered. Please set 'primaryKey: true' in a columns which has unique value for each record and index`);
      }

      if (isCompositePrimaryKey(res as AdminForthResource)) {
        const virtualPk = res.columns.find((col) => col.primaryKey && col.virtual);
        if (virtualPk) {
          afLogger.error(`Resource '${res.resourceId}' has virtual column '${virtualPk.name}' marked as primaryKey, which is not allowed`);
        }
        if (!this.connectors[res.dataSource].supportsCompositePrimaryKey) {
          afLogger.error(
            `Resource '${res.resourceId}' has composite primary key (${primaryKeyColumnNames(res as AdminForthResource).join(', ')}), ` +
            `but data source '${res.dataSource}' connector does not support composite primary keys. ` +
            `Please update connector package to version which supports them`
          );
        }
      }

    }));

    this.statuses.dbDiscover = 'done';

    for (const res of this.config.resources) {
      if (!isCompositePrimaryKey(res)) {
        continue;
      }
      if (this.config.auth?.usersResourceId === res.resourceId) {
        afLogger.error(
          `Resource '${res.resourceId}' is used as auth.usersResourceId, so it must have single primaryKey column, ` +
          `but it has composite primary key (${primaryKeyColumnNames(res).join(', ')})`
        );
      }
      const referencingColumn = this.config.resources.reduce((found, otherRes) => found || (
        otherRes.columns.find((col) => (
          col.foreignResource?.resourceId === res.resourceId ||
          col.foreignResource?.polymorphicResources?.some((pr) => pr.resourceId === res.resourceId)
        )) && { resourceId: otherRes.resourceId, column: otherRes.columns.find((col) => (
          col.foreignResource?.resourceId === res.resourceId ||
          col.foreignResource?.polymorphicResources?.some((pr) => pr.resourceId === res.resourceId)
        )).name }
      ), null as null | { resourceId: string, column: string });
      if (referencingColumn) {
        afLogger.error(
          `Column '${referencingColumn.column}' of resource '${referencingColumn.resourceId}' has foreignResource pointing to ` +
          `resource '${res.resourceId}' which has composite primary key (${primaryKeyColumnNames(res).join(', ')}). ` +
          `foreignResource to resources with composite primary key is not supported yet`
        );
      }
    }

    for (const res of this.config.resources) {
      this.configValidator.postProcessAfterDiscover(res);
    } 
    // resource plugins are validated by postProcessAfterDiscover, global ones belong to no resource
    for (const plugin of this.config.globalPlugins ?? []) {
      plugin.validateConfigAfterDiscover?.(this);
    }

    const hookExecutors: ResourceHookExecutors = {
      create: (params) => this.executeCreateResourceRecord(params),
      update: (params) => this.executeUpdateResourceRecord(params),
      delete: (params, cascadeChildren) => this.executeDeleteResourceRecord(params, cascadeChildren),
    };
    this.operationalResources = {};
    this.config.resources.forEach((resource) => {
      this.operationalResources[resource.resourceId] = new OperationalResource(
        this.connectors[resource.dataSource],
        resource,
        (data, adminUser, options) => new UserScopedResource(data, this, hookExecutors, adminUser, options),
        (data, options) => new SystemResource(data, hookExecutors, options),
      );
    });
    
    const adminforthSecret = process.env.ADMINFORTH_SECRET;
    if (!adminforthSecret) {
      throw new Error(`ADMINFORTH_SECRET environment not set
        Please set ADMINFORTH_SECRET environment variable to a random string to secure your admin panel.
        ADMINFORTH_SECRET variable is used to sign JWT tokens
      `);
    }
    if (adminforthSecret.length < 16) {
      afLogger.warn(`ADMINFORTH_SECRET is too short (${adminforthSecret.length} characters). ` +
        'It is the key that signs every auth cookie: a guessable value lets anyone forge a session for any user. ' +
        'Generate one with: openssl rand -hex 32');
    }
  }

  async getAllTables(): Promise<{ [dataSourceId: string]: string[] }> {
    const results: { [dataSourceId: string]: string[] } = {};
  
    if (!this.config.databaseConnectors) {
      this.config.databaseConnectors = {...this.connectorClasses};
    }
    
    await Promise.all(
      Object.entries(this.connectors).map(async ([dataSourceId, connector]) => {
        if (typeof connector.getAllTables === 'function') {
          try {
            const tables = await connector.getAllTables();
            results[dataSourceId] = tables;
          } catch (err) {
            afLogger.error(`Error getting tables for dataSource ${dataSourceId}: ${err}`);
            results[dataSourceId] = [];
          }
        } else {
          results[dataSourceId] = [];
        }
      })
    );
  
    return results;
  }

  async getAllColumnsInTable(
    tableName: string,
    requestedDataSourceId?: string
  ): Promise<{ [dataSourceId: string]: Array<{ name: string; type?: string; isPrimaryKey?: boolean; isUUID?: boolean; }> }> {
    const results: { [dataSourceId: string]: Array<{ name: string; type?: string; isPrimaryKey?: boolean;  isUUID?: boolean; }> } = {};
  
    if (!this.config.databaseConnectors) {
      this.config.databaseConnectors = { ...this.connectorClasses };
    }
  
    await Promise.all(
      Object.entries(this.connectors)
        .filter(([dataSourceId]) => !requestedDataSourceId || dataSourceId === requestedDataSourceId)
        .map(async ([dataSourceId, connector]) => {
        if (typeof connector.getAllColumnsInTable === 'function') {
          try {
            const columns = await connector.getAllColumnsInTable(tableName);
            results[dataSourceId] = columns.map(column => ({
              ...column,
              isUUID: isProbablyUUIDColumn(column),
            }));
          } catch (err) {
            afLogger.error(`Error getting columns for table ${tableName} in dataSource ${dataSourceId}: ${err}`);
            results[dataSourceId] = [];
          }
        } else {
          results[dataSourceId] = [];
        }
      })
    );
  
    return results;
  }
  

  async bundleNow({ hotReload=false, buildTime=false }) {
    await this.codeInjector.bundleNow({ hotReload, buildTime });
  }

  async getUserByPk(pk: string) {
    // if database discovery is not done, throw
    if (this.statuses.dbDiscover !== 'done') {
      if (this.statuses.dbDiscover === 'running') {
        throw new Error('Database discovery is running. You can\'t use data API while database discovery is not finished.\n'+
          'Consider moving your code to a place where it will be executed after database discovery is already done (after await admin.discoverDatabases())');
      }
      throw new Error('Database discovery is not yet started. You can\'t use data API before database discovery is done. \n'+
        'Call admin.discoverDatabases() first and await it before using data API');
    }

    const resource = this.config.resources.find((res) => res.resourceId === this.config.auth.usersResourceId);
    if (!resource) {
      const similar = suggestIfTypo(this.config.resources.map((res) => res.resourceId), this.config.auth.usersResourceId);
      throw new Error(`No resource with  ${this.config.auth.usersResourceId} found. ${similar ? 
        `Did you mean '${similar}' in config.auth.usersResourceId?` : 'Please set correct resource in config.auth.usersResourceId'}`
      );
    }
    const users = await this.connectors[resource.dataSource].getData({
      resource,
      filters: { operator: AdminForthFilterOperators.AND, subFilters: [
        { field: resource.columns.find((col) => col.primaryKey).name, operator: AdminForthFilterOperators.EQ, value: pk },
      ]},
      limit: 1,
      offset: 0,
      sort: [],
    });
    return users.data[0] || null;
  }

  /**
   * Create record and execute hooks.
   * @deprecated Being replaced by the Data API. Use
   * `adminforth.resource(id).asUser(adminUser, { meta }).create(record)` for anything a user
   * requested, `adminforth.resource(id).asSystem({ adminUser }).create(record)` to run hooks
   * without permission checks, or `adminforth.resource(id).create(record)` for plain data access.
   * @param params - Parameters for record creation. See CreateResourceRecordParams.
   * @returns Result of record creation. See CreateResourceRecordResult.
   */
  async createResourceRecord(
    params: CreateResourceRecordParams,
  ): Promise<CreateResourceRecordResult> {
    this.warnDeprecatedResourceMutation('createResourceRecord', params.resource.resourceId, 'create');
    return this.executeCreateResourceRecord(params);
  }

  private async executeCreateResourceRecord(
    params: CreateResourceRecordParams,
  ): Promise<CreateResourceRecordResult> {
    const { resource, record, adminUser, extra } = params;

    normalizeRecordValues(resource, record);

    const err = validateRecordValues(resource, record, 'create')
      ?? await runRecordValidators(resource, record, record, this);
    if (err) {
      return { error: err };
    }

    const recordWithVirtualColumns = { ...record };

    // execute hook if needed
    for (const hook of listify(resource.hooks?.create?.beforeSave)) {
      afLogger.debug(`🪲 Hook beforeSave ${hook}`);
      const resp = await hook({ 
        resource, 
        record, 
        adminUser,
        adminforth: this,
        extra,
      });
      if (!resp || (typeof resp.ok !== 'boolean' && (!resp.error && !resp.redirectToRecordId))) {
        throw new Error(
          `Invalid return value from beforeSave hook. Expected: { ok: boolean, error?: string | null, redirectToRecordId?: any }.\n` +
          `Note: Return { ok: false, error: null, redirectToRecordId } to stop creation and redirect to an existing record.`
        );
      }
      if ('newRecordId' in resp) {
        throw new Error(removedInV4(`Resource "${resource.resourceId}" hooks.create.beforeSave result "newRecordId"`, 'redirectToRecordId'));
      }
      if (resp.ok === false && !resp.error) {
        const { error, redirectToRecordId } = resp;
        return {
          error: error == null || redirectToRecordId ? 'Operation aborted by hook' : 'Operation refused by hook',
          redirectToRecordId,
        };
      }
      if (resp.error) {
        return { error: resp.error };
      }
    }

    // remove virtual columns from record
    for (const column of resource.columns.filter((col) => col.virtual)) {
      if (record[column.name] != null) {
        recordWithVirtualColumns[column.name] = record[column.name];
      }
      delete record[column.name];
    }
    const connector = this.connectors[resource.dataSource];
    afLogger.trace(`🪲🆕 creating record createResourceRecord, record: ${JSON.stringify(record)}`);
    const { error, createdRecord } = await connector.createRecord({ resource, record, adminUser });
    if ( error ) {
      return { error };
    }
    
    const primaryKey = isCompositePrimaryKey(resource)
      ? encodeRecordId(resource, createdRecord)
      : createdRecord[resource.columns.find((col) => col.primaryKey).name];

    // execute hook if needed
    const warnings: string[] = [];
    for (const hook of listify(resource.hooks?.create?.afterSave)) {
      afLogger.trace(`🪲 Hook afterSave ${hook}`);
      const resp = await hook({ 
        recordId: primaryKey, 
        resource, 
        record: createdRecord, 
        adminUser,
        adminforth: this,
        recordWithVirtualColumns,
        extra,
      });

      const hookRespError = hookResponseError(resp);
      if (hookRespError) {
        return hookRespError;
      }
      if (resp.warning) {
        warnings.push(resp.warning);
      }
    }

    return { error, createdRecord, ...(warnings.length && { warnings }) };
  }

  /**
   * record is partial record with only changed fields
   * 
   * Update record by id and execute hooks.
   * @deprecated Being replaced by the Data API. Use
   * `adminforth.resource(id).asUser(adminUser, { meta }).update(pk, updates)` for anything a
   * user requested, `adminforth.resource(id).asSystem({ adminUser }).update(pk, updates)` to run
   * hooks without permission checks, or `adminforth.resource(id).update(pk, updates)` for plain
   * data access.
   * @param params - Parameters for record update. See UpdateResourceRecordParams.
   * @returns Result of record update. See UpdateResourceRecordResult.
   */
  async updateResourceRecord(
    params: UpdateResourceRecordParams,
  ): Promise<UpdateResourceRecordResult> {
    if ('record' in params) {
      throw new Error(removedInV4('updateResourceRecord param "record"', 'updates'));
    }
    this.warnDeprecatedResourceMutation('updateResourceRecord', params.resource.resourceId, 'update');
    return this.executeUpdateResourceRecord(params);
  }

  private async executeUpdateResourceRecord(
    params: UpdateResourceRecordParams,
  ): Promise<UpdateResourceRecordResult> {
    const { resource, recordId, oldRecord, adminUser, extra, updates } = params;
    normalizeRecordValues(resource, updates);
    const err = validateRecordValues(resource, updates, 'edit')
      ?? await runRecordValidators(resource, updates, { ...oldRecord, ...updates }, this);
    if (err) {
      return { error: err };
    }

    // remove editReadonly columns from record
    for (const column of resource.columns.filter((col) => col.editReadonly)) {
      if (column.name in updates)
        delete updates[column.name];
    }

    // execute hook if needed
    for (const hook of listify(resource.hooks?.edit?.beforeSave)) {
      const resp = await hook({
        recordId,
        resource,
        updates,
        oldRecord,
        adminUser,
        adminforth: this,
        extra,
      });
      const hookRespError = hookResponseError(resp);
      if (hookRespError) {
        return hookRespError;
      }
    }

    const newValues = {};
    const connector = this.connectors[resource.dataSource];

    for (const recordField in updates) {
      if (updates[recordField] !== oldRecord[recordField]) {
        // leave only changed fields to reduce data transfer/modifications in db
        const column = resource.columns.find((col) => col.name === recordField);
        if (!column || !column.virtual) {
          // exclude virtual columns
          newValues[recordField] = updates[recordField];
        }
      }
    }

    if (Object.keys(newValues).length > 0) {
      try {
        connector.assertCompositePrimaryKeySupported?.(resource);
      } catch (e) {
        return { error: e.message };
      }
      const { error } = await connector.updateRecord({ resource, recordId, newValues });
      if ( error ) {
        return { error };
      }
    }
    
    // execute hook if needed
    for (const hook of listify(resource.hooks?.edit?.afterSave)) {
      const resp = await hook({
        resource,
        updates,
        adminUser,
        oldRecord,
        recordId,
        adminforth: this,
        extra,
      });
      const hookRespError = hookResponseError(resp);
      if (hookRespError) {
        return hookRespError;
      }
    }
    
    return { error: null };
  }

  /**
   * Delete record by id and execute hooks.
   * @deprecated Being replaced by the Data API. Use
   * `adminforth.resource(id).asUser(adminUser, { meta }).delete(pk)` for anything a user
   * requested, `adminforth.resource(id).asSystem({ adminUser }).delete(pk)` to run hooks
   * without permission checks, or `adminforth.resource(id).delete(pk)` for plain data access.
   * @param params - Parameters for record deletion. See DeleteResourceRecordParams.
   * @returns Result of record deletion. See DeleteResourceRecordResult.
   */
  async deleteResourceRecord(
    params: DeleteResourceRecordParams,
  ): Promise<DeleteResourceRecordResult> {
    this.warnDeprecatedResourceMutation('deleteResourceRecord', params.resource.resourceId, 'delete');
    return this.executeDeleteResourceRecord(params);
  }

  private async executeDeleteResourceRecord(
    params: DeleteResourceRecordParams,
    cascadeChildren = false,
  ): Promise<DeleteResourceRecordResult> {
    const { resource, recordId, adminUser, record, extra } = params;
    this.connectors[resource.dataSource].assertCompositePrimaryKeySupported?.(resource);
    for (const hook of listify(resource.hooks?.delete?.beforeSave)) {
      const resp = await hook({
        resource,
        record,
        adminUser,
        recordId,
        adminforth: this,
        extra,
      });
      const hookRespError = hookResponseError(resp);
      if (hookRespError) {
        return hookRespError;
      }
    }

    if (cascadeChildren) {
      const cascadeResult = await cascadeChildrenDelete(
        resource,
        recordId,
        { adminUser, extra },
        this,
        (childParams) => this.executeDeleteResourceRecord(childParams),
      );
      if (cascadeResult.error) {
        return cascadeResult;
      }
    }

    const connector = this.connectors[resource.dataSource];
    await connector.deleteRecord({ resource, recordId, pkValues: compositePkValues(connector, resource, recordId) });

    for (const hook of listify(resource.hooks?.delete?.afterSave)) {
      const resp = await hook({
        resource,
        record,
        adminUser,
        recordId,
        adminforth: this,
        extra,
      });
      const hookRespError = hookResponseError(resp);
      if (hookRespError) {
        return hookRespError;
      }
    }

    return { error: null };
  }

  private warnedDeprecatedResourceMutations = new Set<string>();

  private warnDeprecatedResourceMutation(
    method: 'createResourceRecord' | 'updateResourceRecord' | 'deleteResourceRecord',
    resourceId: string,
    operation: 'create' | 'update' | 'delete',
  ): void {
    // these run on every CRUD action of every plugin, so warn once per resource and method
    const warnKey = `${resourceId}.${method}`;
    if (this.warnedDeprecatedResourceMutations.has(warnKey)) {
      return;
    }
    this.warnedDeprecatedResourceMutations.add(warnKey);
    // frames: this method, the deprecated method, then the plugin or app code which has to migrate
    const caller = new Error().stack?.split('\n')[3]?.trim();
    afLogger.warn(
      `${method} is deprecated and will be removed in the next major version`
      + `${caller ? ` (called ${caller})` : ''}. `
      + `Use adminforth.resource('${resourceId}').asUser(adminUser, { meta }).${operation}(...) `
      + `for anything a user requested, adminforth.resource('${resourceId}').asSystem({ adminUser }).${operation}(...) `
      + `to run hooks without permission checks, or adminforth.resource('${resourceId}').${operation}(...) `
      + `for plain data access.`,
    );
  }

  async runAction({
    resourceId,
    actionId,
    recordId,
    adminUser,
    extra = {},
    response,
    tr,
  }: {
    resourceId: string,
    actionId: string,
    recordId: string | number,
    adminUser: AdminUser,
    extra,
    response?: any,
    tr?: any,
  }) {
    const resource = this.config.resources.find(
      (res) => res.resourceId === resourceId
    );

    if (!resource) {
      return {
        ok: false,
        error: `Resource '${resourceId}' not found`,
      };
    }

    const action = resource.options.actions?.find(
      (act) => act.id === actionId
    );

    if (!action) {
      return {
        ok: false,
        error: `Action '${actionId}' not found`,
      };
    }

    if (!action.action) {
      return {
        ok: false,
        error: `Action '${actionId}' has no action handler`,
      };
    }

    if (typeof action.allowed === 'function') {
      const { allowedActions } = await interpretResource(
        adminUser,
        resource,
        {},
        ActionCheckSource.CustomActionRequest,
        this
      );

      const execAllowed = await action.allowed({
        adminUser,
        standardAllowedActions: allowedActions,
      });

      if (!execAllowed) {
        return {
          ok: false,
          error: `Action '${actionId}' not allowed`,
        };
      }
      if (typeof execAllowed === 'string') {
        return { ok: false, error: execAllowed };
      }
    } else if (action.allowed === false) {
      return { ok: false, error: `Action '${actionId}' not allowed` };
    }

      return await action.action({
        recordId: String(recordId),
        adminUser,
        resource,
        adminforth: this,
        response: response as any,
        tr: tr as any,
        extra,
      });
  }

  resource(resourceId: string): IOperationalResource {
    if (this.statuses.dbDiscover !== 'done') {
      if (this.statuses.dbDiscover === 'running') {
        throw new Error('Database discovery is running. You can\'t use data API while database discovery is not finished.\n'+
          'Consider moving your code to a place where it will be executed after database discovery is already done (after await admin.discoverDatabases())');
      } else {
        throw new Error('Database discovery is not yet started. You can\'t use data API before database discovery is done. \n'+
          'Call admin.discoverDatabases() first and await it before using data API');
      }
    }
    if (!this.operationalResources[resourceId]) {
      const closeName = suggestIfTypo(Object.keys(this.operationalResources), resourceId);
      throw new Error(`Resource with id '${resourceId}' not found${closeName ? `. Did you mean '${closeName}'?` : ''}`);
    }
    return this.operationalResources[resourceId];
  }

  setupEndpoints(server: IHttpServer) {
    this.restApi.registerEndpoints(server);
  }

}

export default AdminForth;
