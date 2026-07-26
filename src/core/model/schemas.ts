import { z } from "zod";

import type { JsonValue } from "./types";

const jsonScalarSchema = z.union([
  z.string(),
  z.number().finite(),
  z.boolean(),
  z.null(),
]);

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([
    jsonScalarSchema,
    z.array(jsonValueSchema),
    z.record(z.string(), jsonValueSchema),
  ]),
);

const identifierSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[A-Za-z0-9_-]+$/u);

export const columnSchema = z
  .object({
    id: identifierSchema,
    name: z.string().min(1).max(512),
    order: z.number().finite(),
    color: z.string().max(128).optional(),
  })
  .passthrough();

export const fieldDefinitionSchema = z
  .object({
    id: identifierSchema,
    yamlKey: z.string().min(1).max(256),
    name: z.string().min(1).max(512),
    dataType: z.string().min(1).max(128),
    builtIn: z.boolean(),
    order: z.number().finite(),
    visible: z.boolean(),
    showOnCard: z.boolean(),
    options: z.array(jsonValueSchema).optional(),
    defaultValue: jsonValueSchema.optional(),
    linkProfiles: z.array(jsonValueSchema).optional(),
    scope: z.string().max(128).optional(),
  })
  .passthrough();

export const sprintSchema = z
  .object({
    id: identifierSchema,
    name: z.string().min(1).max(512),
    startDate: z.string().min(1).max(64),
    endDate: z.string().min(1).max(64),
    color: z.string().max(128),
    created: z.string().min(1).max(64),
  })
  .passthrough();

export const epicSchema = z
  .object({
    id: identifierSchema,
    name: z.string().min(1).max(512),
    color: z.string().max(128),
    description: z.string().max(1_000_000),
    targetDate: z.string().max(64),
    icon: jsonValueSchema,
    iconColor: jsonValueSchema,
    created: z.string().min(1).max(64),
  })
  .passthrough();

export const boardDocumentSchema = z
  .object({
    version: z.number().int(),
    columns: z.array(columnSchema).max(10_000),
    tagColors: z.record(z.string(), z.string()).default({}),
    fieldDefinitions: z.array(fieldDefinitionSchema).max(10_000).default([]),
    displaySettings: z.record(z.string(), jsonValueSchema).default({}),
    sprints: z.array(sprintSchema).max(100_000).optional(),
    epics: z.array(epicSchema).max(100_000).optional(),
    ganttConfig: z.record(z.string(), jsonValueSchema).optional(),
  })
  .passthrough();

export type BoardDocument = z.infer<typeof boardDocumentSchema>;

