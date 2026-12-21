import express from 'express';
import AdminForth, {  AdminUser, Filters, IAdminForth } from '../adminforth/index.js';
import * as z from 'zod';
import usersResource from "./resources/adminuser.js";
import { fileURLToPath } from 'url';
import path from 'path';
import { Decimal } from 'decimal.js';
import { initApi } from './api.js';
import SQLiteConnector from '../connectors/adminforth-connector-sqlite/index.js';
import PostgresConnector from '../connectors/adminforth-connector-postgres/index.js';
import MongoConnector from '../connectors/adminforth-connector-mongo/index.js';
import MysqlConnector from '../connectors/adminforth-connector-mysql/index.js';
import ClickhouseConnector from '../connectors/adminforth-connector-clickhouse/index.js';

import cars_SQLITE_resource from './resources/cars_resources/cars_SL.js';
import cars_MyS_resource from './resources/cars_resources/cars_MyS.js';
import cars_PG_resource from './resources/cars_resources/cars_PG.js';
import cars_Mongo_resource from './resources/cars_resources/cars_mongo.js';
import cars_Ch_resource from './resources/cars_resources/cars_Ch.js';

import m2m_sqlite from './resources/many2many_resources/m2m_sqlite.js';
import m2m_mysql from './resources/many2many_resources/m2m_mysql.js';
import m2m_pg from './resources/many2many_resources/m2m_PG.js';
import m2m_mongo from './resources/many2many_resources/m2m_mongo.js';
import m2m_ch from './resources/many2many_resources/m2m_ch.js';

import background_jobs_resource, { EXAMPLE_JOB_HANDLER_NAME, startExampleBackgroundJob } from './resources/background_jobs.js';
import BackgroundJobsPlugin from '../plugins/adminforth-background-jobs/index.js';

import auditLogsResource from "./resources/auditLogs.js"
import loginHistoryResource from './resources/loginHistory.js';
import sessionsResource from "./resources/agent_resources/sessions.js";
import dashboardConfigsResource from './resources/dashboard_configs.js';
import turnsResource from './resources/agent_resources/turns.js';
import checkpointsResource from './resources/agent_resources/checkpoints.js';
import { FICTIONAL_CAR_BRANDS, FICTIONAL_CAR_MODELS_BY_BRAND, ENGINE_TYPES, BODY_TYPES } from './custom/cars_data.js';
import passkeysResource from './resources/passkeys.js';
import carsDescriptionImage from './resources/cars_description_image.js';
import carMeta from './resources/car_meta.js';
import translations from "./resources/translations.js";
import adminExternalIdentitiesResource from './resources/adminUserExternalIdentities.js';
import key_value_resource from './resources/key_value_resource.js';
import crudManualApproveResource from './resources/crud_manual_approve.js';
import mcpAuthSecretsResource from './resources/mcpAuthSecrets.js';

import { logger } from '../adminforth/modules/logger.js';

import { globalPlugins } from './globalPlugins.js';
import { AGENT_USER_EMAIL } from './utils.js';

const ADMIN_BASE_URL = '';

export const admin = new AdminForth({
  baseUrl: ADMIN_BASE_URL,
  databaseConnectors: {
    sqlite: SQLiteConnector,
    postgres: PostgresConnector,
    mongodb: MongoConnector,
    mysql: MysqlConnector,
    clickhouse: ClickhouseConnector,
  },
  auth: {
    rateLimit: ['500/5m'],
    usersResourceId: 'adminuser',
    usernameField: 'email',
    passwordHashField: 'password_hash',
    rememberMeDuration: '30d', 
    loginBackgroundImage: 'https://images.unsplash.com/photo-1534239697798-120952b76f2b?q=80&w=3389&auto=format&fit=crop&ixlib=rb-4.0.3&ixid=M3wxMjA3fDB8MHxwaG90by1wYWdlfHx8fGVufDB8fHx8fA%3D%3D',
    loginBackgroundPosition: '1/2',
    loginPromptHTML: async () => { 
      const adminforthUserExists = await admin.resource("adminuser").count(Filters.EQ('email', 'adminforth')) > 0;
      if (adminforthUserExists) {
        return "Please use <b>adminforth</b> as username and <b>adminforth</b> as password"
      }
    },
    avatarUrl: async (adminUser)=>{
      const plugin = admin.getPluginsByClassName('UploadPlugin').find(p => p.pluginOptions.pathColumnName === 'avatar') as any; 
      if (!plugin) {
        throw new Error('Upload plugin for avatar not found');
      }
      if (adminUser.dbUser.avatar === null || adminUser.dbUser.avatar === undefined || adminUser.dbUser.avatar === '') {
        return '';
      }
      const imageUrl = await plugin.getFileDownloadUrl(adminUser.dbUser.avatar || '', 3600);
      return imageUrl;
    }, 
  },
  customization: {
    brandName: "dev-demo",
    title: "dev-demo",
    favicon: '@@/assets/favicon.png',
    brandLogo: '@@/assets/logo.svg',
    datesFormat: 'DD MMM',
    timeFormat: 'HH:mm a',
    showBrandNameInSidebar: true,
    showBrandLogoInSidebar: true,
    emptyFieldPlaceholder: '-',
    customPages: [
      {
        path: '/public-page',
        component: {
          file: '@@/PublicPage.vue',
          meta: {
            sidebarAndHeader: 'none',
          },
        },
      },
    ],
    styles:{
      colors: {
        light: {
          // color for links, focus rings and other accents
          primary: '#16537e',
          // the action buttons follow the brand color instead of ink
          buttons: {
            // background: 'alias:lightPrimary',
            // border: 'alias:lightPrimary',
            // hover: 'alias:lightPrimary darken',
            // borderHover: 'alias:lightPrimary darken',
            // text: 'alias:lightPrimary inverse',
          },
          // color for sidebar and text
          sidebar: {
            main:'#232323', 
            text:'white'
          },
        },
        // graphite: near-black neutral ground, muted sidebar and a white accent instead of a brand color
        dark: {
          primary: '#E5E5E5',
          html: '#0A0A0A',
          navbar: '#0A0A0A',
          list: '#0A0A0A',
          sidebar: {
            main: '#0A0A0A',
            text: '#A3A3A3'
          },
          announcementBG: '#262626',
          announcementText: '#E5E5E5',
          buttons: {
            background: 'alias:darkPrimary',
            border: 'alias:darkPrimary',
            hover: 'alias:darkPrimary darken',
            borderHover: 'alias:darkPrimary darken',
            text: 'alias:darkPrimary inverse',
          },
        }
      }
    }
  },
  componentsToExplicitRegister: [
    { 
      file: '@@/JobCustomComponent.vue',
      meta: {
        label: 'Job Custom Component',
      }
    }
  ],
  dataSources: [
    {
      id: 'sqlite',
      url: `${process.env.SQLITE_URL}`
    },
    {
      id: 'mongo',
      url: 'mongodb://127.0.0.1:27028/demo?retryWrites=true&w=majority&authSource=admin',
    },
    {
      id: 'postgres',
      url: 'postgres://demo:demo@localhost:53321/dev_demo',
    },
    {
      id: 'mysql',
      url: 'mysql://demo:demo@localhost:3307/dev_demo?allowPublicKeyRetrieval=true',
    },
    {
      id: 'clickhouse',
      url: 'clickhouse://demo:demo@localhost:28124/demo',
    }
  ],
  resources: [
    usersResource,
    auditLogsResource,
    loginHistoryResource,
    cars_SQLITE_resource,
    cars_MyS_resource,
    cars_PG_resource,
    cars_Mongo_resource,
    cars_Ch_resource,
    m2m_sqlite,
    m2m_mysql,
    m2m_pg,
    m2m_mongo,
    m2m_ch,
    passkeysResource,
    carsDescriptionImage,
    carMeta,
    translations,
    background_jobs_resource,
    sessionsResource,
    turnsResource,
    checkpointsResource,
    dashboardConfigsResource,
    adminExternalIdentitiesResource,
    key_value_resource,
    crudManualApproveResource,
    mcpAuthSecretsResource,
  ],
  menu: [
    { type: 'heading', label: 'SYSTEM' },
    {
      label: 'Af Components',
      icon: 'flowbite:chart-pie-solid',
      component: '@@/AfComponents.vue',
      path: '/af-components',
    },
    {
      label: 'Dashboard',
      path: '/overview',
      homepage: true,
      icon: 'flowbite:chart-pie-solid',
      component: '@@/Dashboard.vue',
    },
    {
      type: 'divider'
    },
    {
      label: 'Cars',
      icon: 'flowbite:cart-solid',
      open: true,
      children: [
        {
          label: 'Cars (SQLITE)',
          resourceId: 'cars_sl',
          itemId: 'carsSqliteUnlisted',
          badge: async (adminUser: AdminUser, adminForth: IAdminForth) => adminForth.resource('cars_sl').count([Filters.EQ('listed', false)]),
          badgeTooltip: 'Cars waiting for listing approval',
        },
        {
          label: 'Cars (MySQL)',
          resourceId: 'cars_mysql',
        },
        {
          label: 'Cars (PostgreSQL)',
          resourceId: 'cars_pg',
        },
        {
          label: 'Cars (MongoDB)',
          resourceId: 'cars_mongo',
        },
        {
          label: 'Cars (ClickHouse)',
          resourceId: 'cars_ch',
        }
      ],
    },
    {
      type: 'gap'
    },
    {
      label: 'System tests',
      icon: 'flowbite:shield-solid',
      component: '@@/SystemTest.vue',
      path: '/system-tests',
    },
    {
      label: 'Users',
      icon: 'flowbite:user-solid',
      resourceId: 'adminuser'
    },
    {
      label: 'Audit Logs',
      icon: 'flowbite:search-outline',
      resourceId: 'audit_logs',
    },
    {
      label: 'Login History',
      icon: 'lucide:log-in',
      resourceId: 'login_history',
    },
    {
      label: 'Translations',
      icon: 'material-symbols:translate',
      resourceId: 'translations',
    },
    {
      label: 'Background Jobs',
      icon: 'flowbite:briefcase-solid',
      resourceId: 'jobs',
    },
    {
      label: 'Agent Sessions',
      icon: 'heroicons:sparkles-solid',
      resourceId: 'sessions',
    },
    {
      label: 'Agent Turns',
      icon: 'heroicons:sparkles-solid',
      resourceId: 'turns',
    },
    {
      label: 'Key-Value Store',
      icon: 'material-symbols:key',
      resourceId: 'key_values',
    },
    {
      label: 'Approvals',
      icon: 'flowbite:clipboard-check-solid',
      resourceId: 'crud_manual_approve',
    }
  ],
  globalPlugins: globalPlugins,
});

let lastJobId: string | null = null;
let taskNumberCounter = 0;

if (fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const app = express();
  app.use(express.json());

  app.post(`${ADMIN_BASE_URL}/api/create-job/`,
    admin.express.withSchema(
      {
        description: 'Starts the demo background job and returns immediate job start confirmation.',
        request: z.object({}),
        response: z.object({
          ok: z.boolean(),
          message: z.string(),
        }),
      },
      admin.express.authorize(
        async (req: any, res: any) => {
        const backgroundJobsPlugin = admin.getPluginByClassName<BackgroundJobsPlugin>('BackgroundJobsPlugin');
        if (!backgroundJobsPlugin) {
          res.status(404).json({ error: 'BackgroundJobsPlugin not found' });
          return;
        }
        const newJobId = await startExampleBackgroundJob(backgroundJobsPlugin, req.adminUser);
        lastJobId = newJobId;
        taskNumberCounter = 12; // just random number
        res.json({ok: true, message: 'Job started', jobId: newJobId });
        }
      ),
    )
  );

  app.post(`${ADMIN_BASE_URL}/api/add-task-to-last-job/`,
    admin.express.withSchema(
      {
        description: 'Add a task to the last started job.',
        request: z.object({}),
        response: z.object({
          ok: z.boolean(),
          message: z.string(),
        }),
      },
      admin.express.authorize(
        async (req: any, res: any) => {
          if (!lastJobId) {
            res.status(400).json({ error: 'No job has been started yet' });
            return;
          }
          const backgroundJobsPlugin = admin.getPluginByClassName<BackgroundJobsPlugin>('BackgroundJobsPlugin');
          if (!backgroundJobsPlugin) {
            res.status(404).json({ error: 'BackgroundJobsPlugin not found' });
            return;
          }
          try {
            await backgroundJobsPlugin.addNewTasksToExistingJob(lastJobId, [{
              state: {
                task_number: taskNumberCounter++,
                task_counter: 0.1,
              },
            }]);
          } catch (error) {
            logger.error('Error adding task to the last job:', error);
            res.status(500).json({ error: 'Error adding task to the last job' });
            return;
          }
          res.json({ok: true, message: 'Task added to last job', jobId: lastJobId });
        }
      ),
    )
  );

  app.post(`${ADMIN_BASE_URL}/api/delete-task-from-last-job/`,
    admin.express.withSchema(
      {
        description: 'Delete a task from the last started job.',
        request: z.object({
          taskIndex: z.number(),
        }),
        response: z.object({
          ok: z.boolean(),
          message: z.string(),
        }),
      },
      admin.express.authorize(
        async (req: any, res: any) => {
          if (!lastJobId) {
            res.status(400).json({ error: 'No job has been started yet' });
            return;
          }
          const backgroundJobsPlugin = admin.getPluginByClassName<BackgroundJobsPlugin>('BackgroundJobsPlugin');
          if (!backgroundJobsPlugin) {
            res.status(404).json({ error: 'BackgroundJobsPlugin not found' });
            return;
          }
          try {
            await backgroundJobsPlugin.deleteTasksFromExistingJob(lastJobId, req.body.taskIndex);

          } catch (error) {
            logger.error('Error deleting task from the last job:', error);
            res.status(500).json({ error: 'Error deleting task from the last job' });
            return;
          }
          res.json({ok: true, message: 'Task deleted from last job', jobId: lastJobId });
        }
      ),
    )
  );

  initApi(app, admin);

  const port = Number(process.env.PORT || 3123);
  
  admin.bundleNow({ hotReload: process.env.NODE_ENV === 'development' }).then(() => {
    logger.info('Bundling AdminForth SPA done.');
  });
 
  admin.express.serve(app);

  const backgroundJobsPlugin = admin.getPluginByClassName<BackgroundJobsPlugin>('BackgroundJobsPlugin');

  backgroundJobsPlugin.registerTaskHandler({
    // job handler name
    jobHandlerName: EXAMPLE_JOB_HANDLER_NAME,
    //handler function
    handler: async ({ jobId, setTaskStateField, getTaskStateField, getState }) => {
      const state = await getState();

      for (let second = 0; second < 3; second++) {
        const taskCounter = await getTaskStateField('task_counter');
        await new Promise(resolve => setTimeout(resolve, 1000));
        await setTaskStateField('task_counter', taskCounter+1);
      }

      await backgroundJobsPlugin.updateJobFieldsAtomically(jobId, async () => {
        const jobState = await backgroundJobsPlugin.getJobState(jobId);
        await backgroundJobsPlugin.setJobStateField(jobId, 'counter', jobState.counter + 1);
        await backgroundJobsPlugin.setJobStateField(jobId, 'commited_tasks', `${jobState.commited_tasks}${state.task_number} `);
      });
    },
    //limit of tasks, that are running in parallel
    parallelLimit: 2
  })
  
  backgroundJobsPlugin.registerTaskDetailsComponent({
    jobHandlerName: EXAMPLE_JOB_HANDLER_NAME, // Handler name
    component: { 
      file: '@@/JobCustomComponent.vue'  //custom component for the job details
    },
  })
  admin.discoverDatabases().then(async () => {
    if (await admin.resource('adminuser').count() === 0) {
      await admin.resource('adminuser').create({
        email: 'adminforth',
        password_hash: await AdminForth.Utils.generatePasswordHash('adminforth'),
        role: 'superadmin',
      });
    }
    if (await admin.resource('adminuser').count(Filters.EQ('email', AGENT_USER_EMAIL)) === 0) {
      await admin.resource('adminuser').create({
        email: AGENT_USER_EMAIL,
        password_hash: await AdminForth.Utils.generatePasswordHash(AGENT_USER_EMAIL),
        role: 'superadmin',
      });
    }
    if (await admin.resource('cars_sl').count() === 0) {
      for (let i = 0; i < 100; i++) {
        const engine_type = ENGINE_TYPES[Math.floor(Math.random() * ENGINE_TYPES.length)].value;
        await admin.resource('cars_sl').create({
          id: `${i}`,
          model: `${FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]} ${FICTIONAL_CAR_MODELS_BY_BRAND[FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]][Math.floor(Math.random() * 4)]}`,
          price: Decimal(Math.random() * 10000).toFixed(2),
          engine_type: engine_type,
          engine_power: engine_type === 'electric' ? null : Math.floor(Math.random() * 400) + 100,
          production_year: Math.floor(Math.random() * 31) + 1990,
          listed: i % 2 == 0,
          mileage: Math.floor(Math.random() * 200000),
          body_type: BODY_TYPES[Math.floor(Math.random() * BODY_TYPES.length)].value,
          secret_field: `secret_${i}`,
        });
      };
    }
    if (await admin.resource('cars_mongo').count() === 0) {
      for (let i = 0; i < 100; i++) {
        const engine_type = ENGINE_TYPES[Math.floor(Math.random() * ENGINE_TYPES.length)].value;
        await admin.resource('cars_mongo').create({
          _id: `_${i}`,
          model: `${FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]} ${FICTIONAL_CAR_MODELS_BY_BRAND[FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]][Math.floor(Math.random() * 4)]}`,
          price: Decimal(Math.random() * 10000).toFixed(2),
          engine_type: engine_type,
          engine_power: engine_type === 'electric' ? null : Math.floor(Math.random() * 400) + 100,
          production_year: Math.floor(Math.random() * 31) + 1990,
          listed: i % 2 == 0,
          mileage: Math.floor(Math.random() * 200000),
          body_type: BODY_TYPES[Math.floor(Math.random() * BODY_TYPES.length)].value,
          secret_field: `secret_${i}`,
        });
      };
    }

    if (await admin.resource('cars_mysql').count() === 0) {
      for (let i = 0; i < 100; i++) {
        const engine_type = ENGINE_TYPES[Math.floor(Math.random() * ENGINE_TYPES.length)].value;
        await admin.resource('cars_mysql').create({
          id: `${i}`,
          model: `${FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]} ${FICTIONAL_CAR_MODELS_BY_BRAND[FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]][Math.floor(Math.random() * 4)]}`,
          price: Decimal(Math.random() * 10000).toFixed(2),
          engine_type: engine_type,
          engine_power: engine_type === 'electric' ? null : Math.floor(Math.random() * 400) + 100,
          production_year: Math.floor(Math.random() * 31) + 1990,
          listed: i % 2 == 0,
          mileage: Math.floor(Math.random() * 200000),
          body_type: BODY_TYPES[Math.floor(Math.random() * BODY_TYPES.length)].value,
          secret_field: `secret_${i}`,
        });
      };
    }

    if (await admin.resource('cars_pg').count() === 0) {
      for (let i = 0; i < 100; i++) {
        const engine_type = ENGINE_TYPES[Math.floor(Math.random() * ENGINE_TYPES.length)].value;
        await admin.resource('cars_pg').create({
          id: `${i}`,
          model: `${FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]} ${FICTIONAL_CAR_MODELS_BY_BRAND[FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]][Math.floor(Math.random() * 4)]}`,
          price: Decimal(Math.random() * 10000).toFixed(2),
          engine_type: engine_type,
          engine_power: engine_type === 'electric' ? null : Math.floor(Math.random() * 400) + 100,
          production_year: Math.floor(Math.random() * 31) + 1990,
          listed: i % 2 == 0,
          mileage: Math.floor(Math.random() * 200000),
          body_type: BODY_TYPES[Math.floor(Math.random() * BODY_TYPES.length)].value,
          secret_field: `secret_${i}`,
        });
      };
    }

    if (await admin.resource('cars_ch').count() === 0) {
      for (let i = 0; i < 100; i++) {
        const engine_type = ENGINE_TYPES[Math.floor(Math.random() * ENGINE_TYPES.length)].value;
        await admin.resource('cars_ch').create({
          id: `${i}`,
          model: `${FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]} ${FICTIONAL_CAR_MODELS_BY_BRAND[FICTIONAL_CAR_BRANDS[Math.floor(Math.random() * FICTIONAL_CAR_BRANDS.length)]][Math.floor(Math.random() * 4)]}`,
          price: Decimal(Math.random() * 10000).toFixed(2),
          engine_type: engine_type,
          engine_power: engine_type === 'electric' ? null : Math.floor(Math.random() * 400) + 100,
          production_year: Math.floor(Math.random() * 31) + 1990,
          listed: i % 2 == 0,
          mileage: Math.floor(Math.random() * 200000),
          body_type: BODY_TYPES[Math.floor(Math.random() * BODY_TYPES.length)].value,
          secret_field: `secret_${i}`,
        });
      };
    }
  });

  admin.express.listen(port, () => {
    logger.info(`\x1b[38;5;249m ⚡ AdminForth is available at\x1b[1m\x1b[38;5;46m http://localhost:${port}${ADMIN_BASE_URL}\x1b[0m\n`);
  });
}
