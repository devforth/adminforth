import type { AdminForthResource, IAdminForth, IAdminForthDataSourceConnectorBase } from '../types/Back.js';
import { Filters } from '../types/Back.js';

/** Postgres (22P02, 22003) and ClickHouse (376, 457) answer with these codes when a value does not fit the type of the key. */
const WRONG_KEY_TYPE_CODES = ['22P02', '22003', '376', '457'];

/** The targets can have different key types: a value that does not fit one of them is just not a record of that target. */
async function targetExists(connector: IAdminForthDataSourceConnectorBase, resource: AdminForthResource, value: any): Promise<boolean> {
  const primaryKey = resource.columns.find((candidate) => candidate.primaryKey);
  try {
    connector.validateAndSetFieldValue?.(primaryKey, value);
  } catch {
    return false;
  }
  try {
    const { data } = await connector.getData({
      resource,
      limit: 1,
      offset: 0,
      filters: Filters.AND(Filters.EQ(primaryKey.name, value)),
      sort: [],
    });
    return data.length > 0;
  } catch (error) {
    if (WRONG_KEY_TYPE_CODES.includes(error?.code)) {
      return false;
    }
    throw error;
  }
}

/** Fill discriminator columns only after user-provided columns have passed access checks. */
export async function resolvePolymorphicReferences(
  resource: AdminForthResource,
  record: Record<string, any>,
  adminforth: IAdminForth,
  oldRecord?: Record<string, any>,
): Promise<void> {
  for (const column of resource.columns) {
    const foreignResource = column.foreignResource;
    if (!foreignResource?.polymorphicOn || !(column.name in record)) {
      continue;
    }

    let discriminator: string | null | undefined = oldRecord ? null : undefined;
    if (record[column.name] === null) {
      record[foreignResource.polymorphicOn] = foreignResource.polymorphicResources.find((target) => target.resourceId === null)?.whenValue ?? null;
      continue;
    }
    if (record[column.name]) {
      for (const target of foreignResource.polymorphicResources) {
        if (target.resourceId === null) {
          continue;
        }
        const targetResource = adminforth.config.resources.find((candidate) => candidate.resourceId === target.resourceId);
        if (!targetResource) {
          continue;
        }
        if (await targetExists(adminforth.connectors[targetResource.dataSource], targetResource, record[column.name])) {
          discriminator = target.whenValue;
          break;
        }
      }
    } else {
      continue;
    }

    if (!oldRecord || oldRecord[foreignResource.polymorphicOn] !== discriminator) {
      record[foreignResource.polymorphicOn] = discriminator;
    }
  }
}
