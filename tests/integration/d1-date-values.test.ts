import { env } from "cloudflare:test";
import { AutoRouter } from "itty-router";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { D1CreateEndpoint, D1ListEndpoint, D1UpdateEndpoint, fromIttyRouter } from "../../src";

const EventSchema = z.object({
  id: z.number().optional(),
  title: z.string(),
  created_at: z.coerce.date(),
});

class EventCreateEndpoint extends D1CreateEndpoint {
  _meta = { model: { tableName: "events", schema: EventSchema, primaryKeys: ["id"] } };
  dbName = "DB";
}

class EventUpdateEndpoint extends D1UpdateEndpoint {
  _meta = { model: { tableName: "events", schema: EventSchema, primaryKeys: ["id"] } };
  dbName = "DB";
}

class EventListEndpoint extends D1ListEndpoint {
  _meta = { model: { tableName: "events", schema: EventSchema, primaryKeys: ["id"] } };
  dbName = "DB";
  filterFields = ["created_at"];
  orderByFields = ["id"];
}

describe("D1 endpoints with date values", () => {
  const router = fromIttyRouter(AutoRouter({ base: "/api" }), { base: "/api" });
  router.post("/events", EventCreateEndpoint);
  router.put("/events/:id", EventUpdateEndpoint);
  router.get("/events", EventListEndpoint);

  beforeEach(async () => {
    await env.DB.prepare("DROP TABLE IF EXISTS events").run();
    await env.DB.prepare(
      "CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, created_at TEXT)",
    ).run();
  });

  it("creates a record whose schema field is a date", async () => {
    const response = await router.fetch(
      new Request("https://example.com/api/events", {
        method: "POST",
        body: JSON.stringify({ title: "launch", created_at: "2023-01-01T00:00:00.000Z" }),
        headers: { "Content-Type": "application/json" },
      }),
      env,
    );

    expect(response.status).toBe(201);
    const stored = await env.DB.prepare("SELECT created_at FROM events").first<{ created_at: string }>();
    expect(stored?.created_at).toBe("2023-01-01T00:00:00.000Z");
  });

  it("updates a record whose schema field is a date", async () => {
    await env.DB.prepare("INSERT INTO events (title, created_at) VALUES ('launch', '2023-01-01T00:00:00.000Z')").run();

    const response = await router.fetch(
      new Request("https://example.com/api/events/1", {
        method: "PUT",
        body: JSON.stringify({ title: "launch", created_at: "2024-02-02T00:00:00.000Z" }),
        headers: { "Content-Type": "application/json" },
      }),
      env,
    );

    expect(response.status).toBe(200);
    const stored = await env.DB.prepare("SELECT created_at FROM events").first<{ created_at: string }>();
    expect(stored?.created_at).toBe("2024-02-02T00:00:00.000Z");
  });

  it("filters a list on a date field", async () => {
    await env.DB.prepare("INSERT INTO events (title, created_at) VALUES ('launch', '2023-01-01T00:00:00.000Z')").run();
    await env.DB.prepare("INSERT INTO events (title, created_at) VALUES ('retro', '2023-06-01T00:00:00.000Z')").run();

    const response = await router.fetch(
      new Request("https://example.com/api/events?created_at=2023-01-01T00:00:00.000Z"),
      env,
    );

    expect(response.status).toBe(200);
    const body = (await response.json()) as { result: Array<{ title: string }> };
    expect(body.result.map((row) => row.title)).toEqual(["launch"]);
  });
});
