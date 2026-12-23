import { env } from "cloudflare:test";
import { AutoRouter } from "itty-router";
import { beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { D1ListEndpoint, fromIttyRouter } from "../../src";

describe("D1 ListEndpoint filter on a nullable field", () => {
  class CategoryListEndpoint extends D1ListEndpoint {
    _meta = {
      model: {
        tableName: "categories",
        schema: z.object({
          id: z.number().int(),
          name: z.string(),
          parent_id: z.number().int().nullable(),
          label: z.string().nullable(),
        }),
        primaryKeys: ["id"],
      },
    };
    dbName = "DB";
    filterFields = ["name", "parent_id", "label"];
    searchFields = ["name"];
  }

  const router = fromIttyRouter(AutoRouter());
  router.get("/categories", CategoryListEndpoint);

  beforeEach(async () => {
    await env.DB.prepare("DROP TABLE IF EXISTS categories").run();
    await env.DB.prepare(
      "CREATE TABLE categories (id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER, label TEXT)",
    ).run();
    await env.DB.prepare(
      "INSERT INTO categories VALUES (1, 'Books', NULL, NULL), (2, 'Novels', 1, 'new'), (3, 'Music', NULL, 'new'), (4, 'Essays', 1, '')",
    ).run();
  });

  it.each([
    ["", [1, 2, 3, 4]],
    ["?parent_id=", [1, 3]],
    ["?parent_id=1", [2, 4]],
    ["?label=", [1]],
    ["?parent_id=&label=new", [3]],
    ["?label=new&parent_id=", [3]],
    ["?parent_id=&name=Books", [1]],
    ["?parent_id=&search=mus", [3]],
  ])("should list the matching rows for '%s'", async (query, expectedIds) => {
    const response = await router.fetch(new Request(`https://example.com/categories${query}`), env);
    const data = (await response.json()) as any;

    expect(response.status).toBe(200);
    expect(data.result.map((category: any) => category.id)).toEqual(expectedIds);
    expect(data.result_info.total_count).toBe(expectedIds.length);
  });
});
