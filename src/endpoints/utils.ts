import * as z from "zod";

/**
 * Builds a Zod `.pick()`/`.omit()` mask from a list of keys.
 */
export function keysMask(keys: Array<string>): Record<string, true> {
  return Object.fromEntries(keys.map((key) => [key, true]));
}

/**
 * Removes the defaults from a field, keeping its optional/nullable wrappers, so that an omitted value stays omitted.
 */
export function withoutDefault(field: unknown): z.ZodType {
  if (field instanceof z.ZodDefault || field instanceof z.ZodPrefault) {
    return withoutDefault(field.unwrap());
  }
  if (field instanceof z.ZodOptional) {
    return withoutDefault(field.unwrap()).optional();
  }
  if (field instanceof z.ZodNullable) {
    return withoutDefault(field.unwrap()).nullable();
  }
  return field as z.ZodType;
}
