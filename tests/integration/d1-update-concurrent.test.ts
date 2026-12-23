import { env } from "cloudflare:test";
import { AutoRouter } from "itty-router";
import { beforeEach, describe, expect, it } from "vitest";
import * as z from "zod";
import { D1UpdateEndpoint, fromIttyRouter } from "../../src";

describe("D1 UpdateEndpoint concurrent updates", () => {
  const ArticleSchema = z.object({
    id: z.number().int(),
    title: z.string(),
    summary: z.string(),
    revision: z.number().int(),
  });

  class ArticleUpdateEndpoint extends D1UpdateEndpoint {
    _meta = {
      model: {
        tableName: "articles",
        schema: ArticleSchema,
        primaryKeys: ["id"],
      },
      fields: ArticleSchema.pick({ id: true, title: true, summary: true }).partial(),
    };
    dbName = "DB";
  }

  /** Runs `write` between the SELECT and the UPDATE of the request, like a concurrent request would. */
  function endpointInterruptedBy(write: () => Promise<unknown>) {
    return class extends ArticleUpdateEndpoint {
      override async before(oldObj: any, filters: any) {
        await write();
        return super.before(oldObj, filters);
      }
    };
  }

  async function update(endpoint: typeof ArticleUpdateEndpoint, body: Record<string, unknown>) {
    const router = fromIttyRouter(AutoRouter());
    router.patch("/articles/:id", endpoint);
    const response = await router.fetch(
      new Request("https://example.com/articles/1", {
        method: "PATCH",
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
      env,
    );
    const data = (await response.json()) as any;

    expect(response.status).toBe(200);
    expect(data.result).toEqual(await env.DB.prepare("SELECT * FROM articles WHERE id = 1").first());
    return data.result;
  }

  beforeEach(async () => {
    await env.DB.prepare("DROP TABLE IF EXISTS articles").run();
    await env.DB.prepare(
      "CREATE TABLE articles (id INTEGER PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL, revision INTEGER NOT NULL)",
    ).run();
    await env.DB.prepare("INSERT INTO articles VALUES (1, 'Old title', 'Old summary', 1)").run();
  });

  it("should keep a concurrent change to a field that is not in the request", async () => {
    const endpoint = endpointInterruptedBy(() => update(ArticleUpdateEndpoint, { summary: "New summary" }));

    expect(await update(endpoint, { title: "New title" })).toEqual({
      id: 1,
      title: "New title",
      summary: "New summary",
      revision: 1,
    });
  });

  it("should write every field of the request, even one that matches the row it read", async () => {
    const endpoint = endpointInterruptedBy(() =>
      update(ArticleUpdateEndpoint, { title: "Other title", summary: "Other summary" }),
    );

    expect(await update(endpoint, { title: "Old title", summary: "New summary" })).toEqual({
      id: 1,
      title: "Old title",
      summary: "New summary",
      revision: 1,
    });
  });

  it("should write the fields changed by before()", async () => {
    class RevisionedUpdateEndpoint extends ArticleUpdateEndpoint {
      override async before(oldObj: any, filters: any) {
        oldObj.revision += 1;
        filters.updatedData.revision = oldObj.revision;
        return filters;
      }
    }

    expect(await update(RevisionedUpdateEndpoint, { title: "New title" })).toEqual({
      id: 1,
      title: "New title",
      summary: "Old summary",
      revision: 2,
    });
  });

  it("should keep a concurrent change to a field that the schema removes from the request", async () => {
    const endpoint = endpointInterruptedBy(() =>
      env.DB.prepare("UPDATE articles SET revision = revision + 1 WHERE id = 1").run(),
    );

    // The client sends the whole row back, but `revision` is not part of `fields`
    const body = { title: "New title", summary: "Old summary", revision: 1 };
    expect((await update(endpoint, body)).revision).toBe(2);
  });

  it("should write a value that before() copies from another row", async () => {
    await env.DB.prepare("INSERT INTO articles VALUES (2, 'Other title', 'Other summary', 7)").run();

    class InheritingUpdateEndpoint extends ArticleUpdateEndpoint {
      override async before(_oldObj: any, filters: any) {
        const other = await this.getObject({ filters: [{ field: "id", operator: "EQ", value: 2 }] });
        filters.updatedData.revision = other?.revision;
        return filters;
      }
    }

    expect((await update(InheritingUpdateEndpoint, { title: "New title" })).revision).toBe(7);
  });

  it("should write everything when update() is called again", async () => {
    class TwoStepUpdateEndpoint extends ArticleUpdateEndpoint {
      override async update(oldObj: any, filters: any) {
        await super.update(oldObj, { ...filters, updatedData: { unknown_column: "ignored" } });
        const updated = await super.update(oldObj, { ...filters, updatedData: { revision: 5 } });
        return super.update(updated, { ...filters, updatedData: { ...filters.updatedData, revision: 1 } });
      }
    }

    expect(await update(TwoStepUpdateEndpoint, { title: "New title" })).toEqual({
      id: 1,
      title: "New title",
      summary: "Old summary",
      revision: 1,
    });
  });

  it("should write a value that a getUpdatedData() override adds to the row", async () => {
    class ForcedSummaryUpdateEndpoint extends ArticleUpdateEndpoint {
      override async getUpdatedData(oldObj: any) {
        return super.getUpdatedData({ ...oldObj, summary: "Forced summary" });
      }
    }

    expect(await update(ForcedSummaryUpdateEndpoint, { title: "New title" })).toEqual({
      id: 1,
      title: "New title",
      summary: "Forced summary",
      revision: 1,
    });
  });

  it("should return the current row when the request sets no field", async () => {
    const endpoint = endpointInterruptedBy(() => update(ArticleUpdateEndpoint, { summary: "New summary" }));

    expect(await update(endpoint, {})).toEqual({
      id: 1,
      title: "Old title",
      summary: "New summary",
      revision: 1,
    });
  });
});
