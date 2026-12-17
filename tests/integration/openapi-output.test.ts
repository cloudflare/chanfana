import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import { Hono } from "hono";
import { AutoRouter } from "itty-router";
import { load } from "js-yaml";
import { describe, expect, it } from "vitest";
import * as z from "zod";
import { fromHono, fromIttyRouter, OpenAPIRoute } from "../../src";
import { buildRequest } from "../utils";

class YamlRoundTripEndpoint extends OpenAPIRoute {
  schema = {
    tags: ["Yaml"],
    summary: "Endpoint with values that are tricky to serialize as YAML",
    description: "Multi-line\ndescription: with a colon, 'quotes' and \"double quotes\"",
    request: {
      query: z.object({
        flag: z.boolean().optional().describe("yes"),
        version: z.string().default("1.0"),
        empty: z.string().default(""),
        whitespace: z.string().default("   "),
        nullish: z.string().nullable().optional(),
        octalLike: z.string().default("0123"),
      }),
    },
    responses: {
      "200": {
        description: "on",
        content: {
          "application/json": {
            schema: z.object({
              count: z.number().int().min(0),
              tags: z.array(z.enum(["null", "true", "~", "no"])),
            }),
          },
        },
      },
    },
  };

  async handle() {
    return { count: 0, tags: [] };
  }
}

class StringFormatsEndpoint extends OpenAPIRoute {
  schema = {
    responses: {
      "200": {
        description: "String formats",
        content: {
          "application/json": {
            schema: z.object({
              guid: z.guid(),
              cidrv4: z.cidrv4(),
              cidrv6: z.cidrv6(),
              base64url: z.base64url(),
              time: z.iso.time(),
              duration: z.iso.duration(),
            }),
          },
        },
      },
    },
  };

  async handle() {
    return {};
  }
}

const catSchema = z.object({ kind: z.literal("cat"), meows: z.boolean() }).openapi("Cat");
const dogSchema = z.object({ kind: z.literal("dog"), barks: z.boolean() }).openapi("Dog");
const petSchema = z.discriminatedUnion("kind", [catSchema, dogSchema]);
const carSchema = z.object({ kind: z.literal("car"), wheels: z.number() }).openapi("Car");

class NestedDiscriminatedUnionEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      body: {
        content: {
          "application/json": {
            schema: z.discriminatedUnion("kind", [petSchema, carSchema]),
          },
        },
      },
    },
    responses: {
      "200": { description: "ok" },
    },
  };

  async handle() {
    const data = await this.getValidatedData<typeof this.schema>();
    return { kind: data.body.kind };
  }
}

describe("openapi.yaml output", () => {
  it("hono: yaml document parses to the same schema as openapi.json", async () => {
    const router = fromHono(new Hono());
    router.get("/yaml", YamlRoundTripEndpoint);

    const jsonResp = await router.fetch(new Request("http://localhost/openapi.json"));
    const yamlResp = await router.fetch(new Request("http://localhost/openapi.yaml"));

    expect(yamlResp.status).toBe(200);
    expect(yamlResp.headers.get("content-type")).toContain("text/yaml");
    expect(load(await yamlResp.text())).toEqual(await jsonResp.json());
  });

  it("itty-router: yaml document parses to the same schema as openapi.json", async () => {
    const router = fromIttyRouter(AutoRouter());
    router.get("/yaml", YamlRoundTripEndpoint);

    const jsonResp = await router.fetch(buildRequest({ method: "GET", path: "/openapi.json" }));
    const yamlResp = await router.fetch(buildRequest({ method: "GET", path: "/openapi.yaml" }));

    expect(yamlResp.status).toBe(200);
    expect(yamlResp.headers.get("content-type")).toContain("text/yaml");
    expect(load(await yamlResp.text())).toEqual(await jsonResp.json());
  });
});

class RegexPathParamEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      params: z.object({ id: z.number() }),
    },
    responses: {
      "200": { description: "ok" },
    },
  };

  async handle() {
    const data = await this.getValidatedData<typeof this.schema>();
    return { id: data.params.id };
  }
}

class ExtendedOpenApiMetadataEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      query: z.object({
        filter: z.string().openapi({ example: "active" }).optional().nullable().default("active"),
      }),
    },
    responses: {
      "200": {
        description: "Extended schema response",
        content: {
          "application/json": {
            schema: z
              .object({ id: z.string().openapi({ example: "1" }) })
              .openapi("BaseItem")
              .extend({ label: z.string().openapi({ example: "demo" }) })
              .openapi("ExtendedItem"),
          },
        },
      },
    },
  };

  async handle() {
    return { id: "1", label: "demo" };
  }
}

describe("openapi schema generation", () => {
  it("drops hono regex constraints from path parameters", async () => {
    const child = fromHono(new Hono());
    child.get("/:id{[0-9]+}", RegexPathParamEndpoint);

    const router = fromHono(new Hono());
    router.get("/posts/:id{[0-9]+}", RegexPathParamEndpoint);
    router.get("/codes/:code{[a-z]{2,3}}/items", () => new Response("ok"));
    router.route("/users/:userId{[0-9]+}/posts", child);

    const schema = router.schema;
    expect(Object.keys(schema.paths)).toEqual(["/posts/{id}", "/codes/{code}/items", "/users/{userId}/posts/{id}"]);
    expect(schema.paths["/codes/{code}/items"].get.operationId).toBe("get_codes_code_items");
    expect(schema.paths["/codes/{code}/items"].get.parameters.map((p: { name: string }) => p.name)).toEqual(["code"]);

    const resp = await router.fetch(new Request("http://localhost/posts/12"));
    expect(resp.status).toBe(200);
    expect(await resp.json()).toEqual({ id: 12 });
  });

  it("documents the root route as /", async () => {
    const child = fromHono(new Hono());
    child.get("/", YamlRoundTripEndpoint);

    const router = fromHono(new Hono());
    router.get("/", YamlRoundTripEndpoint);
    router.route("/child", child);

    expect(Object.keys(router.schema.paths)).toEqual(["/", "/child"]);
  });

  it("documents the root route as / with itty-router", async () => {
    const child = fromIttyRouter(AutoRouter({ base: "/child" }), { base: "/child" });
    child.get("/", YamlRoundTripEndpoint);

    const router = fromIttyRouter(AutoRouter());
    router.get("/", YamlRoundTripEndpoint);
    router.all("/child/*", child);

    expect(Object.keys(router.schema.paths)).toEqual(["/", "/child"]);
  });

  it("documents a nested root route mounted at /", async () => {
    const child = fromHono(new Hono());
    child.get("/", YamlRoundTripEndpoint);
    child.get("/foo", YamlRoundTripEndpoint);

    const router = fromHono(new Hono());
    router.route("/", child);

    expect(Object.keys(router.schema.paths)).toEqual(["/", "/foo"]);
  });

  it("documents the root route with a base as the base path", async () => {
    const router = fromHono(new Hono(), { base: "/api" });
    router.get("/", YamlRoundTripEndpoint);

    expect(Object.keys(router.schema.paths)).toEqual(["/api"]);
  });

  it("documents a nested root route mounted at / under a parent base", async () => {
    const child = fromHono(new Hono());
    child.get("/", YamlRoundTripEndpoint);
    child.get("/foo", YamlRoundTripEndpoint);

    const router = fromHono(new Hono(), { base: "/api" });
    router.route("/", child);

    expect(Object.keys(router.schema.paths)).toEqual(["/api", "/api/foo"]);
  });

  it("documents a deeply nested root route", async () => {
    const grandchild = fromHono(new Hono());
    grandchild.get("/", YamlRoundTripEndpoint);

    const child = fromHono(new Hono());
    child.route("/b", grandchild);

    const router = fromHono(new Hono());
    router.route("/a", child);

    expect(Object.keys(router.schema.paths)).toEqual(["/a/b"]);
  });

  it("generates operationId get for the root route", async () => {
    const router = fromHono(new Hono());
    // Anonymous handler so the operationId falls back to the path-based id
    router.get("/", class extends YamlRoundTripEndpoint {});

    expect(router.schema.paths["/"].get.operationId).toBe("get");
  });

  it("documents zod v4 string formats", async () => {
    const router = fromHono(new Hono());
    router.get("/formats", StringFormatsEndpoint);

    const resp: any = await (await router.fetch(new Request("http://localhost/openapi.json"))).json();
    const props = resp.paths["/formats"].get.responses["200"].content["application/json"].schema.properties;

    expect(props).toEqual({
      guid: { type: "string", format: "uuid" },
      cidrv4: { type: "string", format: "ipv4-cidr" },
      cidrv6: { type: "string", format: "ipv6-cidr" },
      base64url: { type: "string", format: "base64url" },
      time: { type: "string", format: "time" },
      duration: { type: "string", format: "duration" },
    });
  });

  it("documents nested discriminated unions with a discriminator mapping", async () => {
    const router = fromHono(new Hono());
    router.post("/things", NestedDiscriminatedUnionEndpoint);

    const resp: any = await (await router.fetch(new Request("http://localhost/openapi.json"))).json();
    const schema = resp.paths["/things"].post.requestBody.content["application/json"].schema;

    expect(schema.oneOf).toHaveLength(2);
    expect(schema.oneOf[0].discriminator).toEqual({
      propertyName: "kind",
      mapping: {
        cat: "#/components/schemas/Cat",
        dog: "#/components/schemas/Dog",
      },
    });
    expect(schema.oneOf[1]).toEqual({ $ref: "#/components/schemas/Car" });
    expect(Object.keys(resp.components.schemas)).toEqual(expect.arrayContaining(["Cat", "Dog", "Car"]));
  });

  it("validates request bodies against nested discriminated unions", async () => {
    const router = fromHono(new Hono());
    router.post("/things", NestedDiscriminatedUnionEndpoint);

    const post = (body: unknown) =>
      router.fetch(
        new Request("http://localhost/things", {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "Content-Type": "application/json" },
        }),
      );

    const dog = await post({ kind: "dog", barks: true });
    expect(dog.status).toBe(200);
    expect(await dog.json()).toEqual({ kind: "dog" });

    const car = await post({ kind: "car", wheels: 4 });
    expect(car.status).toBe(200);
    expect(await car.json()).toEqual({ kind: "car" });

    const unknownKind = await post({ kind: "boat" });
    expect(unknownKind.status).toBe(400);

    const missingField = await post({ kind: "cat" });
    expect(missingField.status).toBe(400);
  });

  it("auto-extends ZodType.prototype.openapi for namespace imports, .extend(), and modifier chains", async () => {
    const router = fromHono(new Hono());
    router.get("/extended-item", ExtendedOpenApiMetadataEndpoint);

    const resp: any = await (await router.fetch(new Request("http://localhost/openapi.json"))).json();
    const queryParam = resp.paths["/extended-item"].get.parameters[0];

    expect(queryParam).toMatchObject({
      name: "filter",
      in: "query",
      schema: {
        example: "active",
        default: "active",
      },
    });
    expect(resp.components.schemas.BaseItem).toEqual({
      type: "object",
      properties: {
        id: { type: "string", example: "1" },
      },
      required: ["id"],
    });
    expect(resp.components.schemas.ExtendedItem).toEqual({
      allOf: [
        { $ref: "#/components/schemas/BaseItem" },
        {
          type: "object",
          properties: {
            label: { type: "string", example: "demo" },
          },
          required: ["label"],
        },
      ],
    });
  });

  it("extendZodWithOpenApi only reads ZodType from the zod argument", () => {
    const accessed = new Set<PropertyKey>();
    class FakeZodType {}
    const proxy = new Proxy(
      { ZodType: FakeZodType },
      {
        get(target, prop, receiver) {
          accessed.add(prop);
          return Reflect.get(target, prop, receiver);
        },
      },
    );

    extendZodWithOpenApi(proxy as Parameters<typeof extendZodWithOpenApi>[0]);

    expect([...accessed]).toEqual(["ZodType"]);
    expect(typeof (FakeZodType.prototype as Record<string, unknown>).openapi).toBe("function");
  });
});
