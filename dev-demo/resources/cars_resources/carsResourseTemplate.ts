import { AdminForthDataTypes, AdminForthFilterOperators, AdminForthResourceColumn, AdminForthResourceInput, AdminUser, Filters } from '../../../adminforth/index.js';
import { ENGINE_TYPES, BODY_TYPES } from '../../custom/cars_data.js';

import UploadPlugin from '../../../plugins/adminforth-upload/index.js';
import TwoFactorsAuthPlugin from '../../../plugins/adminforth-two-factors-auth/index.js';
import AuditLogPlugin from '../../../plugins/adminforth-audit-log/index.js';
import RichEditorPlugin from '../../../plugins/adminforth-rich-editor/index.js';
import TextCompletePlugin from '../../../plugins/adminforth-text-complete/index.js';
import importExport from '../../../plugins/adminforth-import-export/index.js';
import ListInPlaceEditPlugin from "../../../plugins/adminforth-list-in-place-edit/index.js";
import BulkAiFlowPlugin from '../../../plugins/adminforth-bulk-ai-flow/index.js';
import ForeignInlineShowPlugin from '../../../plugins/adminforth-foreign-inline-show/index.js';
import MarkdownPlugin from '../../../plugins/adminforth-markdown/index.js';
import QuickFiltersPlugin from '../../../plugins/adminforth-quick-filters/index.js';
import Many2ManyPlugin from '../../../plugins/adminforth-many2many/index.js';
import JSONFormPlugin from '../../../plugins/adminforth-json-form/index.js'
import CloneRowPlugin from '../../../plugins/adminforth-clone-row/index.js';

import CompletionAdapterOpenAIResponses from '../../../adapters/adminforth-completion-adapter-openai-responses/index.js';
import CompletionAdapterGoogleGemini from '../../../adapters/adminforth-completion-adapter-google-gemini/index.js';
import ImageGenerationAdapterOpenAI from '../../../adapters/adminforth-image-generation-adapter-openai/index.js';
import AdminForthStorageAdapterLocalFilesystem from "../../../adapters/adminforth-storage-adapter-local/index.js";
import AdminForthAdapterS3Storage from '../../../adapters/adminforth-storage-adapter-amazon-s3/index.js';
import { levelDbAdapter } from '../../utils.js';
import AdminForthAdapterS3CompatibleStorage from '../../../adapters/adminforth-storage-adapter-s3-compatible/index.js';
import AdminForthImageVisionAdapterOpenAi from '../../../adapters/adminforth-image-vision-adapter-openai/index.js';
import { logger } from '../../../adminforth/modules/logger.js';
import { afLogger } from '../../../adminforth/modules/logger.js';
import ForeignInlineListPlugin from '../../../plugins/adminforth-foreign-inline-list/index.js';
import { s3StorageAdapter } from '../../utils.js';


const CAR_RESOURCE_DB_LABELS = {
  sqlite: 'SQLite',
  mysql: 'MySQL',
  postgres: 'PostgreSQL',
  mongo: 'MongoDB',
  clickhouse: 'ClickHouse',
} as const;

type CarResourceDataSource = keyof typeof CAR_RESOURCE_DB_LABELS;

// bulk-ai-flow picks the adapter per record: stronger models and image quality for premium cars
const openAiApiKey = process.env.OPENAI_API_KEY as string;
const fastText = new CompletionAdapterOpenAIResponses({ openAiApiKey, model: 'gpt-6-luna' });
const smartText = new CompletionAdapterOpenAIResponses({ openAiApiKey, model: 'gpt-6.1-terra' });
const fastVision = new AdminForthImageVisionAdapterOpenAi({ openAiApiKey, model: 'gpt-6-luna' });
const smartVision = new AdminForthImageVisionAdapterOpenAi({ openAiApiKey, model: 'gpt-6.1-terra' });
const lowQualityImages = new ImageGenerationAdapterOpenAI({ openAiApiKey, model: 'gpt-image-2.5-flare', extraParams: { quality: 'low' } });
const highQualityImages = new ImageGenerationAdapterOpenAI({ openAiApiKey, model: 'gpt-image-2.5-flare', extraParams: { quality: 'high' } });

export default function carsResourseTemplate(resourceId: string, dataSource: CarResourceDataSource, pkFileldName: string) {
  return {
    dataSource: dataSource,
    table: 'cars',
    resourceId: resourceId,
    label: `Car - ${CAR_RESOURCE_DB_LABELS[dataSource]}`,
    recordLabel: (r) => `🚘 ${r.model} 🚗`,

    /*********************************************************************************
     

                                        Columns


    *********************************************************************************/
    columns: [
      {
        name: pkFileldName,
        type: AdminForthDataTypes.STRING,
        label: 'Identifier',
        showIn: {
          list: false,
          edit: false,
          create: false,
        },
        primaryKey: true,
        fillOnCreate: ({ initialRecord, adminUser }) => Math.random().toString(36).substring(7),
      },
      {
        name: 'model',
        required: true,
        showIn: { all: true },
        type: AdminForthDataTypes.STRING,
        maxLength: 255,
        minLength: 3,
        validation: [
          {
            regExp: '^\\s*\\S+(\\s+\\S+)+\\s*$',
            message: 'Model must contain at least two words',
          },
        ],
      },
      {
        name: 'price',
        inputSuffix: 'USD',
        allowMinMaxQuery: true,
        editingNote: 'Price is in USD',
        type: AdminForthDataTypes.DECIMAL,
        required: true,
      },
      {
        name: 'created_at',
        type: AdminForthDataTypes.DATETIME,
        allowMinMaxQuery: true,
        // editable so date pickers can be tested on edit, filled on create
        showIn: { create: false },
        fillOnCreate: ({ initialRecord, adminUser }) => (new Date()).toISOString(),
      },
      {
        name: 'engine_type',
        type: AdminForthDataTypes.STRING,
        label: 'Engine Type',
        enum: ENGINE_TYPES,
      },
      {
        name: 'engine_power',
        type: AdminForthDataTypes.INTEGER,
        inputSuffix: 'HP',
        showIf: { engine_type: { $not: 'electric' } },
        required: true,
      },
      {
        name: 'production_year',
        type: AdminForthDataTypes.INTEGER,
        allowMinMaxQuery: true,
        minValue: 1900,
        maxValue: new Date().getFullYear(),
      },
      {
        name: 'description',
        type: AdminForthDataTypes.TEXT,
        sortable: false,
        showIn: { list: false },
        components: {
          show: "@/renderers/RichText.vue",
          list: "@/renderers/RichText.vue",
        },
      },
      {
        name: 'listed',
        required: true,
        type: AdminForthDataTypes.BOOLEAN,
      },
      {
        name: 'mileage',
        allowMinMaxQuery: true,
        type: AdminForthDataTypes.FLOAT,
      },
      {
        name: 'color',
        type: AdminForthDataTypes.STRING,
      },
      {
        name: 'body_type',
        label: 'Body Type',
        enum: BODY_TYPES,
        type: AdminForthDataTypes.STRING,
      },
      {
        name: 'promo_picture',
        type: AdminForthDataTypes.STRING,
        label: 'Promo Picture',
      },
      {
        name: 'generated_promo_picture',
        type: AdminForthDataTypes.STRING,
        label: 'Generated Promo Picture',
      },
      {
        name: 'photos',
        type: AdminForthDataTypes.JSON,
        label: 'Photos',
        isArray: {
          enabled: true,
          itemType: AdminForthDataTypes.STRING,
        },
        showIn: { 
          list: false 
        },
      },
      {
        name: 'specifications',
        type: AdminForthDataTypes.JSON,
        label: 'Specifications',
        sortable: false,
        showIn: {
          list: false,
        },
      },
      {
        name: 'seller_id',
        type: AdminForthDataTypes.STRING,
        foreignResource: {
          resourceId: 'adminuser',
          searchableFields: ["id", "email"],
        }
      },
      {
        name: 'secret_field',
        type: AdminForthDataTypes.STRING,
        backendOnly: true,
        showIn: {
          all: false,
        }
      }
    ],
    plugins: [

    /*********************************************************************************
     

                                        Plugins


    *********************************************************************************/
      new UploadPlugin({
        storageAdapter: process.env.USE_S3 !== 'true' ? new AdminForthStorageAdapterLocalFilesystem({
          fileSystemFolder: "./db/uploads",
          mode: "public", // or "private"
          signingSecret: '1241245',
        }) : new AdminForthAdapterS3Storage({
          bucket: process.env.AWS_BUCKET_NAME as string,
          region: process.env.AWS_REGION as string,
          accessKeyId: process.env.AWS_ACCESS_KEY_ID as string,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string,
          strictContentType: true,
          s3ACL: "public-read"
        }),
        pathColumnName: 'photos',
        allowedFileExtensions: ['jpg', 'jpeg', 'png', 'gif', 'webm', 'webp'],
        maxFileSize: 1024 * 1024 * 20, // 20 MB
        filePath: ({originalFilename, originalExtension, contentType}) => 
              `${dataSource}/car_images/cars/${originalFilename}_${Date.now()}.${originalExtension}`,
        preview: {
          maxShowWidth: "300px",
          maxListWidth: "100px",
        },
      }),
      new UploadPlugin({
        storageAdapter: process.env.USE_S3 !== 'true' ? new AdminForthStorageAdapterLocalFilesystem({
          fileSystemFolder: "./db/uploads",
          mode: "public", // or "private"
          signingSecret: '1241245',
        }) : new AdminForthAdapterS3Storage({
          bucket: process.env.AWS_BUCKET_NAME as string,
          region: process.env.AWS_REGION as string,
          accessKeyId: process.env.AWS_ACCESS_KEY_ID as string,
          secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string,
          strictContentType: true,
          s3ACL: "public-read"
        }),
        pathColumnName: 'promo_picture',
        allowedFileExtensions: ['jpg', 'jpeg', 'png', 'gif', 'webm', 'webp'],
        maxFileSize: 1024 * 1024 * 20, // 20 MB
        filePath: ({originalFilename, originalExtension, contentType}) => 
              `${dataSource}/car_images/cars_promo_images/${originalFilename}_${Date.now()}.${originalExtension}`,
        preview: {
          maxShowWidth: "300px",
          maxListWidth: "100px",
        },
      }),
      new MarkdownPlugin({
        fieldName: 'description',
        maxShowViewContainerHeightPx: 400,
        attachments: {
          attachmentResource: "cars_description_images",
          attachmentFieldName: "image_path",
          attachmentRecordIdFieldName: "record_id",
          attachmentResourceIdFieldName: "resource_id",
          attachmentAltFieldName: "alt_text",
          attachmentTitleFieldName: "title",
        },
        ...(process.env.OPENAI_API_KEY ? {
          completion: {
            adapter: new CompletionAdapterOpenAIResponses({
              openAiApiKey: process.env.OPENAI_API_KEY as string,
              model: 'gpt-6-luna',
            }),
            expert: {
              debounceTime: 250,
            }
          }
        } : {}),
      }),
      // new JsonFormPlugin({
      //   fieldName: 'specifications',
      //   schema: carSpecificationsSchema,
      // }),
      new importExport({
        ...(s3StorageAdapter ? {
          exportViaUpload: {
            storageAdapter: s3StorageAdapter as any
          }
        } : {}),
      }),
      new ListInPlaceEditPlugin({
        columns: ["model", "engine_type", "price"],
      }),
      new CloneRowPlugin({}),
      new ForeignInlineShowPlugin({
        foreignResourceId: 'adminuser',
      }),
      new ForeignInlineListPlugin({
        foreignResourceId: 'cars_description_images',
        modifyTableResourceConfig(resourceConfig) {
          return {
            ...resourceConfig,
            options: {
              ...resourceConfig.options,
              allowedActions: {
                ...resourceConfig.options?.allowedActions,
                create: false,
                edit: false,
                delete: false,
              },
            }
          }
        },
      }),
      new QuickFiltersPlugin({
        filters: [
          {
            name: 'Price',
            enum: [
              { label: 'Budget-Friendly', filters: () => Filters.AND(Filters.GTE('price', '0'), Filters.LTE('price', '3500')) }, 
              { label: 'Mid-Range', filters: () => Filters.AND(Filters.GTE('price', '3501'), Filters.LTE('price', '7000')) }, 
              { label: 'Premium', filters: () => Filters.AND(Filters.GTE('price', '7001'), Filters.LTE('price', '10000')) }, 
            ]
          },
          {
            name: 'Model',
            searchInput: (searchVal) => Filters.ILIKE('model', searchVal)
          },
        ]
      }),
      // new Many2ManyPlugin({
      //   linkedResourceId: 'adminuser'
      // }),
      new JSONFormPlugin({
        fieldName: 'specifications',
        schema: {
            "title": "Specifications",
            "type": "object",
            "additionalProperties": {
              "type": "string"
            }
        }
      }),
    /*********************************************************************************
     
                                        AI Plugins

    *********************************************************************************/
      ...(process.env.OPENAI_API_KEY ? 
        [
          new UploadPlugin({
            storageAdapter: process.env.USE_S3 !== 'true' ? new AdminForthStorageAdapterLocalFilesystem({
              fileSystemFolder: "./db/uploads_promo_generated",
              mode: "public", // or "private"
              signingSecret: '1241245',
            }) : new AdminForthAdapterS3Storage({
              bucket: process.env.AWS_BUCKET_NAME as string,
              region: process.env.AWS_REGION as string,
              accessKeyId: process.env.AWS_ACCESS_KEY_ID as string,
              secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY as string,
              strictContentType: true,
              s3ACL: "public-read"
            }),
            
            pathColumnName: 'generated_promo_picture',
            allowedFileExtensions: ['jpg', 'jpeg', 'png', 'gif', 'webm', 'webp'],
            maxFileSize: 1024 * 1024 * 20, // 20 MB
            filePath: ({originalFilename, originalExtension, contentType}) => 
                  `${dataSource}/car_images/cars_promo_images_generated/${originalFilename}_${Date.now()}.${originalExtension}`,
            preview: {
              maxShowWidth: "300px",
              maxListWidth: "100px",
              previewUrl: ({filePath}) => `https://tmpbucket-adminforth.s3.eu-central-1.amazonaws.com/${filePath}`,
            },
            generation: {
              countToGenerate: 2,
              adapter: new ImageGenerationAdapterOpenAI({
                openAiApiKey: process.env.OPENAI_API_KEY as string,
                model: 'gpt-image-2.5-flare',
              }),
              attachFiles: async ({ record }) => {
                if (!record.promo_picture) {
                  return [];
                }
                return [`https://tmpbucket-adminforth.s3.eu-central-1.amazonaws.com/${record.promo_picture}`];
              },
              generationPrompt: "Generate a high-quality promotional image for a car with model {{model}} and color {{color}}. The car is a {{body_type}} type. The image should be vibrant and eye-catching, suitable for advertising purposes.",
              outputSize: '1536x1024'
            }   
        }),
        new TextCompletePlugin({
          fieldName: 'model',
          adapter: new CompletionAdapterOpenAIResponses({
            openAiApiKey: process.env.OPENAI_API_KEY as string,
            model: 'gpt-6-luna',
          }),
        }),
        new BulkAiFlowPlugin({
          actionName: 'Generate description and Price',
          allowedActions: {
            generate: ({ adminUser }) => adminUser.dbUser.role === 'superadmin',
          },
          askConfirmationBeforeGenerating: true,
          textCompleteAdapter: ({ record }) => record.price > 7000 ? smartText : fastText,
          fillPlainFields: {
            description: "Create a desription for the car with name {{model}} and engine type {{engine_type}}. Desription should be HTML formatted.",
            price: "Based on the car model {{model}} and engine type {{engine_type}}, suggest a competitive market price in USD. Return only the numeric value.",
          },
          rateLimits: { // bulk generation limits
            fillFieldsFromImages: "1/1m", // 1 request per minute
            fillPlainFields: "1/1m",      // 1 request per minute
            generateImages: "1/1m",       // 1 request per minute
          }
        }),
        new BulkAiFlowPlugin({
          actionName: 'Analyze image',
          askConfirmationBeforeGenerating: true,
          visionAdapter: ({ adminUser }) => adminUser.dbUser.role === 'superadmin' ? smartVision : fastVision,
          fillFieldsFromImages: {
            body_type: "What is the body type of the car shown in the image?",
            color: "What is the color of the car shown in the image?",
            mileage: "Estimate the mileage of the car shown in the image in kilometers.",
          },
          attachFiles: async ({ record }) => {
            if (!record.promo_picture) {
              return [];
            }
            return [`https://tmpbucket-adminforth.s3.eu-central-1.amazonaws.com/${record.promo_picture}`];
          },
          rateLimits: { // bulk generation limits
            fillFieldsFromImages: "1/1m", // 1 request per minute
            fillPlainFields: "1/1m",      // 1 request per minute
            generateImages: "1/1m",       // 1 request per two minutes
          }
        }),
        new BulkAiFlowPlugin({
          actionName: 'Generate promo image',
          allowedActions: {
            generate: ({ adminUser }) => adminUser.dbUser.role === 'superadmin',
          },
          askConfirmationBeforeGenerating: true,
          imageGenerationAdapter: lowQualityImages,
          generateImages: {
            generated_promo_picture: {
              adapter: ({ record }) => record.price > 7000 ? highQualityImages : lowQualityImages,
              countToGenerate: 1,
              outputSize: '1536x1024',
              prompt: "Create a high-quality promotional image for a {{color}} car shown on attached image. Generated image should be in anime style",
            }
          },
          rateLimits: { // bulk generation limits
            fillFieldsFromImages: "1/1m", // 1 request per minute
            fillPlainFields: "1/1m",      // 1 request per minute
            generateImages: "1/1m",       // 1 request per minute
          },
          attachFiles: async ({ record }) => {
            if (!record.promo_picture) {
              return [];
            }
            return [`https://tmpbucket-adminforth.s3.eu-central-1.amazonaws.com/${record.promo_picture}`];
          },
        }),
      ] : []),
    ],






    /*********************************************************************************
     

                                        Options


    *********************************************************************************/

    options: {
      listPageSize: 12,
      allowedActions: {
        edit: true,
        delete: true,
        show: true,
        filter: true,
      },
                    defaultFilters: [
                { field: 'listed', operator: AdminForthFilterOperators.EQ, value: true },
              ],
      actions: [
        {
          name: 'Approve Listing',
          icon: 'flowbite:check-outline',
          // bulkConfirmationMessage: 'Are you sure you want to approve listing for selected cars?',
          // bulkSuccessMessage: `Selected cars have been listed successfully!`,
          action: async ({ recordId, adminUser, adminforth, extra, response }) => {
            logger.info(`Admin User is approving listing for record ${recordId} in resource ${resourceId}`);
            //@ts-ignore
            const verificationResult = extra?.verificationResult
            if (!verificationResult) {
              return { ok: false, error: 'No verification result provided', code: 'TWO_FACTOR_REQUIRED' };
            }
            const t2fa = adminforth.getPluginByClassName<TwoFactorsAuthPlugin>('TwoFactorsAuthPlugin');
            const result = await t2fa.verify(verificationResult, {
              adminUser: adminUser,
              userPk: adminUser.pk as string,
              cookies: extra.cookies,
              response: response,
              extra: extra,
            });


            if (!result || 'error' in result) {
              return { ok: false, error: result?.error ?? 'Provided 2fa verification data is invalid' };
            }
            await adminforth
              .getPluginByClassName<AuditLogPlugin>('AuditLogPlugin')
              .logCustomAction({
                resourceId: resourceId,
                recordId: null,
                actionId: 'visitedDashboard',
                oldData: null,
                data: { dashboard: 'main' },
                user: adminUser,
              });



            await adminforth.resource(resourceId).update(recordId, { listed: true });
            return { 
              ok: true, 
              successMessage: "Listed" 
            };
          },
          showIn: {
            list: true,
            showButton: true,
            showThreeDotsMenu: true,
            bulkButton: true,
          },
          customComponent: {
            file: '@@/RequireTwoFaGate.vue'
          },
        }
      ],
    },
  } as AdminForthResourceInput; 
}
