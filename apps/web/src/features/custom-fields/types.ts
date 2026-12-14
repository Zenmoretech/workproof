import type { CustomFieldEntity, CustomFieldType } from '@workproof/shared';

/** A company's own field on jobs or customers (spec §9), as the API returns it. */
export interface CustomFieldDef {
  id: string;
  entity: CustomFieldEntity;
  key: string;
  label: string;
  fieldType: CustomFieldType;
  options: string[];
  required: boolean;
  helpText: string | null;
  sortOrder: number;
  archived: boolean;
}

export type CustomValues = Record<string, string | number | boolean>;
