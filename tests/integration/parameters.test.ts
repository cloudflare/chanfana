import { AutoRouter } from "itty-router";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { fromIttyRouter, OpenAPIRoute } from "../../src";
import { ToDoList, todoRouter } from "../router";
import { buildRequest, findError } from "../utils";

class NumericParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      params: z.object({ pathValue: z.number() }),
      query: z.object({ queryValue: z.number() }),
      headers: z.object({ "x-number": z.number() }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

const numericParametersRouter = fromIttyRouter(AutoRouter());
numericParametersRouter.get("/numeric-parameters/:pathValue", NumericParametersEndpoint);

describe("numeric parameter coercion", () => {
  it.each([
    ["query", "https://example.com/numeric-parameters/1?queryValue=12abc", "1"],
    ["path", "https://example.com/numeric-parameters/12abc?queryValue=1", "1"],
    ["header", "https://example.com/numeric-parameters/1?queryValue=1", "12abc"],
  ])("rejects a partially numeric %s parameter", async (_location, url, headerValue) => {
    const response = await numericParametersRouter.fetch(new Request(url, { headers: { "x-number": headerValue } }));

    expect(response.status).toBe(400);
  });

  it.each([
    ["empty query", "https://example.com/numeric-parameters/1?queryValue=", "1"],
    ["empty header", "https://example.com/numeric-parameters/1?queryValue=1", ""],
    ["whitespace query", "https://example.com/numeric-parameters/1?queryValue=%20%20%20", "1"],
    ["whitespace path", "https://example.com/numeric-parameters/%20%20%20?queryValue=1", "1"],
    ["whitespace header", "https://example.com/numeric-parameters/1?queryValue=1", "   "],
    ["hex query", "https://example.com/numeric-parameters/1?queryValue=0x10", "1"],
    ["binary path", "https://example.com/numeric-parameters/0b10?queryValue=1", "1"],
    ["octal header", "https://example.com/numeric-parameters/1?queryValue=1", "0o10"],
  ])("rejects an unsupported %s parameter", async (_case, url, headerValue) => {
    const response = await numericParametersRouter.fetch(new Request(url, { headers: { "x-number": headerValue } }));

    expect(response.status).toBe(400);
  });

  it("preserves signed decimals and exponent notation", async () => {
    const response = await numericParametersRouter.fetch(
      new Request("https://example.com/numeric-parameters/-.5?queryValue=%2B1.25e2", {
        headers: { "x-number": "-2.5E-1" },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      params: { pathValue: -0.5 },
      query: { queryValue: 125 },
      headers: { "x-number": -0.25 },
    });
  });
});

class OptionalHeadersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      headers: z.object({
        "x-request-id": z.string().optional(),
        "x-locale": z.string().default("en"),
      }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

const optionalHeadersRouter = fromIttyRouter(AutoRouter());
optionalHeadersRouter.get("/optional-headers", OptionalHeadersEndpoint);

describe("optional headers", () => {
  it("accepts a request without optional headers", async () => {
    const response = await optionalHeadersRouter.fetch(new Request("https://example.com/optional-headers"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ headers: { "x-locale": "en" } });
  });
});

class ArrayParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      query: z.object({
        ids: z.number().array().optional(),
        flags: z.array(z.boolean()).optional(),
        days: z.array(z.date()).optional(),
        tags: z.array(z.string()).default([]),
      }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

const arrayParametersRouter = fromIttyRouter(AutoRouter());
arrayParametersRouter.get("/array-parameters", ArrayParametersEndpoint);

describe("array parameter coercion", () => {
  it("coerces every item of a repeated query parameter", async () => {
    const response = await arrayParametersRouter.fetch(
      new Request(
        "https://example.com/array-parameters?ids=1&ids=2.5&flags=true&flags=FALSE&days=2024-01-02&days=2024-03-04&tags=1&tags=true",
      ),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      query: {
        ids: [1, 2.5],
        flags: [true, false],
        days: ["2024-01-02T00:00:00.000Z", "2024-03-04T00:00:00.000Z"],
        tags: ["1", "true"],
      },
    });
  });

  it("coerces a single query parameter into an array", async () => {
    const response = await arrayParametersRouter.fetch(new Request("https://example.com/array-parameters?ids=7"));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ query: { ids: [7], tags: [] } });
  });

  it("rejects an invalid item", async () => {
    const response = await arrayParametersRouter.fetch(
      new Request("https://example.com/array-parameters?ids=1&ids=abc"),
    );
    const resp = await response.json();

    expect(response.status).toBe(400);
    expect(resp.errors).toEqual([
      { code: 7001, message: "Invalid input: expected number, received NaN", path: ["query", "ids", "1"] },
    ]);
  });
});

class CoercedArrayParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      query: z.object({
        flags: z.array(z.coerce.boolean()).optional(),
        nums: z.coerce.number().array().optional(),
        scores: z.array(z.number().catch(0)).optional(),
      }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

class BigIntArrayParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      query: z.object({ ids: z.array(z.bigint()) }),
    },
  };

  async handle() {
    const { query } = await this.getValidatedData<typeof this.schema>();
    return { ids: query.ids.map((id) => id.toString()), types: query.ids.map((id) => typeof id) };
  }
}

class WrappedElementArrayParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      query: z.object({
        optionalNums: z.array(z.number().optional()).optional(),
        nullableFlags: z.array(z.boolean().nullable()).optional(),
        defaultNums: z.array(z.number().default(5)).optional(),
      }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

class PathAndHeaderArrayParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      params: z.object({ ids: z.array(z.number()) }),
      headers: z.object({ "x-flags": z.array(z.boolean()) }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

const coercedArrayParametersRouter = fromIttyRouter(AutoRouter());
coercedArrayParametersRouter.get("/coerced-array-parameters", CoercedArrayParametersEndpoint);
coercedArrayParametersRouter.get("/bigint-array-parameters", BigIntArrayParametersEndpoint);
coercedArrayParametersRouter.get("/wrapped-array-parameters", WrappedElementArrayParametersEndpoint);
coercedArrayParametersRouter.get("/path-array-parameters/:ids", PathAndHeaderArrayParametersEndpoint);

describe("array parameter element coercion", () => {
  it("reads false as false for z.coerce.boolean() items", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/coerced-array-parameters?flags=false&flags=TRUE&flags=False"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ query: { flags: [false, true, false] } });
  });

  it("reads a single false value as [false] for z.coerce.boolean() items", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/coerced-array-parameters?flags=false"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ query: { flags: [false] } });
  });

  it("accepts decimal items for z.coerce.number() arrays", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/coerced-array-parameters?nums=1&nums=-2.5&nums=1e3"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ query: { nums: [1, -2.5, 1000] } });
  });

  it.each([
    ["hex", "0x10"],
    ["binary", "0b1"],
    ["whitespace", "%20"],
  ])("rejects a %s item for z.coerce.number() arrays", async (_case, item) => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request(`https://example.com/coerced-array-parameters?nums=1&nums=${item}`),
    );
    const resp = await response.json();

    expect(response.status).toBe(400);
    expect(resp.errors).toEqual([
      { code: 7001, message: "Invalid input: expected number, received NaN", path: ["query", "nums", "1"] },
    ]);
  });

  it("rejects a single hex value for z.coerce.number() arrays", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/coerced-array-parameters?nums=0x10"),
    );

    expect(response.status).toBe(400);
  });

  it("keeps valid items and applies the fallback to invalid items for .catch() elements", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/coerced-array-parameters?scores=3&scores=abc&scores=4.5&scores=0x10"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ query: { scores: [3, 0, 4.5, 0] } });
  });

  it("coerces bigint items", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/bigint-array-parameters?ids=1&ids=9007199254740993"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      ids: ["1", "9007199254740993"],
      types: ["bigint", "bigint"],
    });
  });

  it("coerces a single bigint value into an array", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/bigint-array-parameters?ids=42"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ids: ["42"], types: ["bigint"] });
  });

  it("rejects an invalid bigint item", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/bigint-array-parameters?ids=1&ids=abc"),
    );
    const resp = await response.json();

    expect(response.status).toBe(400);
    expect(resp.errors[0].path).toEqual(["query", "ids", "1"]);
  });

  it("coerces optional, nullable and default wrapped items", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request(
        "https://example.com/wrapped-array-parameters?optionalNums=1&optionalNums=2&nullableFlags=true&nullableFlags=false&defaultNums=7&defaultNums=8.5",
      ),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      query: { optionalNums: [1, 2], nullableFlags: [true, false], defaultNums: [7, 8.5] },
    });
  });

  it("coerces single optional, nullable and default wrapped items into arrays", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/wrapped-array-parameters?optionalNums=1&nullableFlags=false&defaultNums=7"),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      query: { optionalNums: [1], nullableFlags: [false], defaultNums: [7] },
    });
  });

  it("coerces single-value path and header parameters into arrays", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/path-array-parameters/12", { headers: { "x-flags": "false" } }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      params: { ids: [12] },
      headers: { "x-flags": [false] },
    });
  });

  it("rejects invalid single-value path and header array items", async () => {
    const response = await coercedArrayParametersRouter.fetch(
      new Request("https://example.com/path-array-parameters/12abc", { headers: { "x-flags": "nope" } }),
    );
    const resp = await response.json();

    expect(response.status).toBe(400);
    expect(resp.errors).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ path: ["params", "ids", "0"] }),
        expect.objectContaining({ path: ["headers", "x-flags", "0"] }),
      ]),
    );
  });
});

describe("queryParametersValidation", () => {
  it("requiredFields", async () => {
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: "/todos" }));
    const resp = await request.json();

    // minus 1, because 1 parameter is optional
    expect(resp.errors.length).toEqual(
      // @ts-expect-error
      Object.keys(new ToDoList({}).schema.request.query.shape).length - 1,
    );

    // sanity check some parameters
    expect(findError(resp.errors, "p_number")).toEqual("Invalid input: expected number, received undefined");
    expect(findError(resp.errors, "p_boolean")).toEqual("Invalid input: expected boolean, received undefined");
  });

  it("checkNumberInvalid", async () => {
    const qs = "?p_number=asd";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_number")).toEqual("Invalid input: expected number, received NaN");
  });

  it("checkNumberValidFloat", async () => {
    const qs = "?p_number=12.3";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_number")).toBeUndefined();
  });

  it("checkNumberValidInteger", async () => {
    const qs = "?p_number=12";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_number")).toBeUndefined();
  });

  it("checkStringValid", async () => {
    const qs = "?p_string=asd21_sa";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_string")).toBeUndefined();
  });

  it("checkStringInvalidEmpty", async () => {
    const qs = "?p_string=";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_string")).toEqual("Invalid input: expected string, received null");
  });

  it("checkBooleanInvalid", async () => {
    const qs = "?p_boolean=asd";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_boolean")).toEqual("Invalid input: expected boolean, received string");
  });

  it("checkBooleanValid", async () => {
    const qs = "?p_boolean=false";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_boolean")).toBeUndefined();
  });

  it("checkBooleanValidCaseInsensitive", async () => {
    const qs = "?p_boolean=TrUe";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_boolean")).toBeUndefined();
  });

  it("checkEnumerationSensitiveInvalid", async () => {
    const qs = "?p_enumeration=sfDase";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_enumeration")).toEqual('Invalid option: expected one of "json"|"csv"');
  });

  it("checkEnumerationSensitiveInvalidCase", async () => {
    const qs = "?p_enumeration=Csv";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_enumeration")).toEqual('Invalid option: expected one of "json"|"csv"');
  });

  it("checkEnumerationSensitiveValid", async () => {
    const qs = "?p_enumeration=csv";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_enumeration")).toBeUndefined();
  });

  it("checkEnumerationInsensitiveInvalid", async () => {
    const qs = "?p_enumeration_insensitive=sfDase";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_enumeration_insensitive")).toEqual('Invalid option: expected one of "json"|"csv"');
  });

  it("checkEnumerationInsensitiveValidCase", async () => {
    const qs = "?p_enumeration_insensitive=Csv";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_enumeration_insensitive")).toBeUndefined();
  });

  it("checkEnumerationInsensitiveValid", async () => {
    const qs = "?p_enumeration_insensitive=csv";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_enumeration_insensitive")).toBeUndefined();
  });

  it("checkDatetimeInvalid", async () => {
    const qs = "?p_datetime=2023-13-01";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_datetime")).toEqual("Must be in the following format: YYYY-mm-ddTHH:MM:ssZ");
  });

  it("checkDatetimeInvalid2", async () => {
    const qs = "?p_datetime=sdfg";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_datetime")).toEqual("Must be in the following format: YYYY-mm-ddTHH:MM:ssZ");
  });

  it("checkDatetimeInvalid3", async () => {
    const qs = "?p_datetime=2022-09-15T00:00:00+01Z";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_datetime")).toEqual("Must be in the following format: YYYY-mm-ddTHH:MM:ssZ");
  });

  it("checkDatetimeValid", async () => {
    const qs = "?p_datetime=2022-09-15T00:00:01Z";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_datetime")).toBeUndefined();
  });

  it("checkDatetimeValid2", async () => {
    const qs = "?p_datetime=2022-09-15T00:00:00Z";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_datetime")).toBeUndefined();
  });

  it("checkDateInvalid", async () => {
    const qs = "?p_dateonly=2022-13-15";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_dateonly")).toEqual("Invalid ISO date");
  });

  it("checkDateInvalid3", async () => {
    const qs = "?p_dateonly=2022-09-15T00:0f0:00.0Z";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_dateonly")).toEqual("Invalid ISO date");
  });

  it("checkDateValid", async () => {
    const qs = "?p_dateonly=2022-09-15";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_dateonly")).toBeUndefined();
  });

  it("checkRegexInvalid", async () => {
    const qs = "?p_regex=123765";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_regex")).toBeTruthy();
  });

  it("checkRegexValid", async () => {
    const qs = "?p_regex=%2B919367788755";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_regex")).toBeUndefined();
  });

  it("checkEmailInvalid", async () => {
    const qs = "?p_email=asfdgsdf";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_email")).toEqual("Invalid email address");
  });

  it("checkEmailInvalid2", async () => {
    const qs = "?p_email=asfdgsdf@gmail";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_email")).toEqual("Invalid email address");
  });

  it("checkEmailInvalid3", async () => {
    const qs = "?p_email=@gmail.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_email")).toEqual("Invalid email address");
  });

  it("checkEmailValid", async () => {
    const qs = "?p_email=sdfg@gmail.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_email")).toBeUndefined();
  });

  it("checkUuidInvalid", async () => {
    const qs = "?p_uuid=f31f890-044b-11ee-be56-0242ac120002";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_uuid")).toEqual("Invalid UUID");
  });

  it("checkUuidInvalid2", async () => {
    const qs = "?p_uuid=asdf-sdfg-dsfg-sfdg";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_uuid")).toEqual("Invalid UUID");
  });

  it("checkUuidValid", async () => {
    const qs = "?p_uuid=f31f8b90-044b-11ee-be56-0242ac120002";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_uuid")).toBeUndefined();
  });

  it("checkUuidValid2", async () => {
    const qs = "?p_uuid=f5f26194-0b07-45a4-9a85-94d3db01e7a5";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_uuid")).toBeUndefined();
  });

  it("checkHostnameInvalid", async () => {
    const qs = "?p_hostname=.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_hostname")).toContain("Invalid string: must match pattern");
  });

  it("checkHostnameValid", async () => {
    const qs = "?p_hostname=cloudflare.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_hostname")).toBeUndefined();
  });

  it("checkHostnameValid2", async () => {
    const qs = "?p_hostname=radar.cloudflare.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_hostname")).toBeUndefined();
  });

  it("checkIpv4Invalid", async () => {
    const qs = "?p_ipv4=asdfrre.wer.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_ipv4")).toEqual("Invalid IPv4 address");
  });

  it("checkIpv4Invalid2", async () => {
    const qs = "?p_ipv4=2001:0db8:85a3:0000:0000:8a2e:0370:7334";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_ipv4")).toEqual("Invalid IPv4 address");
  });

  it("checkIpv4Valid", async () => {
    const qs = "?p_ipv4=1.1.1.1";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_ipv4")).toBeUndefined();
  });

  it("checkIpv6Invalid", async () => {
    const qs = "?p_ipv6=asdfrre.wer.com";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_ipv6")).toEqual("Invalid IPv6 address");
  });

  it("checkIpv6Invalid2", async () => {
    const qs = "?p_ipv6=1.1.1.1";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_ipv6")).toEqual("Invalid IPv6 address");
  });

  it("checkIpv6Valid", async () => {
    const qs = "?p_ipv6=2001:0db8:85a3:0000:0000:8a2e:0370:7336";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_ipv6")).toBeUndefined();
  });

  it("checkDateArrayInvalid", async () => {
    const qs = "?p_array_dates=asadasd";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_array_dates")).toEqual("Invalid ISO date");
  });

  it("checkDateArrayValid", async () => {
    const qs = "?p_array_dates=2023-01-01";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_array_dates")).toBeUndefined();
  });

  it("checkDateArrayValid2", async () => {
    const qs = "?p_array_dates=2023-01-01&p_array_dates=2023-01-02";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_array_dates")).toBeUndefined();
  });

  it("checkOptionalMissing", async () => {
    const qs = "?";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_optional")).toBeUndefined();
  });

  it("checkOptionalInvalid", async () => {
    const qs = "?p_optional=asfdasd";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_optional")).toEqual("Invalid input: expected number, received NaN");
  });

  it("checkOptionalValid", async () => {
    const qs = "?p_optional=32";
    const request = await todoRouter.fetch(buildRequest({ method: "GET", path: `/todos${qs}` }));
    const resp = await request.json();

    expect(findError(resp.errors, "p_optional")).toBeUndefined();
  });
});

describe("bodyParametersValidation", () => {
  it("requiredFieldTitle", async () => {
    const request = await todoRouter.fetch(
      buildRequest({
        method: "POST",
        path: "/todos",
        json: () => {
          return {};
        },
      }),
    );
    const resp = await request.json();

    expect(request.status).toEqual(400);

    // the current body implementation only validates 1 field at time
    expect(findError(resp.errors, "title")).toEqual("Invalid input: expected string, received undefined");
  });

  it("requiredFieldTipe", async () => {
    const request = await todoRouter.fetch(
      buildRequest({
        method: "POST",
        path: "/todos",
        json: () => {
          return {
            title: "my todo",
          };
        },
      }),
    );
    const resp = await request.json();

    expect(request.status).toEqual(400);

    // the current body implementation only validates 1 field at time
    expect(findError(resp.errors, "type")).toEqual('Invalid option: expected one of "nextWeek"|"nextMonth"');
  });

  it("validRequest", async () => {
    const request = await todoRouter.fetch(
      buildRequest({
        method: "POST",
        path: "/todos",
        json: () => {
          return {
            title: "my todo",
            type: "nextWeek",
          };
        },
      }),
      {},
      {},
    );
    const resp = await request.json();

    expect(request.status).toEqual(200);

    expect(resp).toEqual({
      todo: { title: "my todo", type: "nextWeek" },
    });
  });

  it("validRequestWithOptionalParameters", async () => {
    const request = await todoRouter.fetch(
      buildRequest({
        method: "POST",
        path: "/todos",
        json: () => {
          return {
            title: "my todo",
            description: "this will be done",
            type: "nextWeek",
          };
        },
      }),
      {},
      {},
    );
    const resp = await request.json();

    expect(request.status).toEqual(200);

    expect(resp).toEqual({
      todo: {
        title: "my todo",
        description: "this will be done",
        type: "nextWeek",
      },
    });
  });

  it("header should be required", async () => {
    const request = await todoRouter.fetch(
      buildRequest({
        method: "get",
        path: "/header",
      }),
      {},
      {},
    );
    const resp = await request.json();

    expect(request.status).toEqual(400);

    expect(resp).toEqual({
      errors: [
        {
          code: 7001,
          message: "Invalid input: expected string, received undefined",
          path: ["headers", "p_hostname"],
        },
      ],
      result: null,
      success: false,
    });
  });

  it("header should be accepted if sent", async () => {
    const request = await todoRouter.fetch(
      buildRequest({
        method: "get",
        path: "/header",
        headers: {
          p_hostname: "www.cloudflare.com",
        },
      }),
      {},
      {},
    );
    const resp = await request.json();

    expect(request.status).toEqual(200);

    expect(resp).toEqual({
      headers: {
        p_hostname: "www.cloudflare.com",
      },
    });
  });
});

class CommaJoinedHeaderArrayParametersEndpoint extends OpenAPIRoute {
  schema = {
    request: {
      headers: z.object({
        "x-ids": z.array(z.number()),
        "x-flags": z.array(z.boolean()),
        "x-tags": z.array(z.string()),
        "x-dates": z.array(z.date()).optional(),
      }),
    },
  };

  async handle() {
    return this.getValidatedData<typeof this.schema>();
  }
}

const commaJoinedHeaderRouter = fromIttyRouter(AutoRouter());
commaJoinedHeaderRouter.get("/comma-joined-header-array-parameters", CommaJoinedHeaderArrayParametersEndpoint);

describe("comma-joined array parameters", () => {
  it("splits a comma-joined header for element types that cannot hold a comma", async () => {
    const response = await commaJoinedHeaderRouter.fetch(
      new Request("https://example.com/comma-joined-header-array-parameters", {
        headers: { "x-ids": "1, 2", "x-flags": "true,false", "x-tags": "a, b" },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      headers: { "x-ids": [1, 2], "x-flags": [true, false], "x-tags": ["a, b"] },
    });
  });

  it("splits the value a runtime joins from repeated headers", async () => {
    const headers = new Headers();
    headers.append("x-ids", "1");
    headers.append("x-ids", "2");
    headers.append("x-flags", "false");
    headers.append("x-flags", "true");
    headers.append("x-tags", "a");
    headers.append("x-tags", "b");

    const response = await commaJoinedHeaderRouter.fetch(
      new Request("https://example.com/comma-joined-header-array-parameters", { headers }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      headers: { "x-ids": [1, 2], "x-flags": [false, true], "x-tags": ["a, b"] },
    });
  });

  it("keeps a string header that contains a comma as one item", async () => {
    const response = await commaJoinedHeaderRouter.fetch(
      new Request("https://example.com/comma-joined-header-array-parameters", {
        headers: { "x-ids": "1", "x-flags": "true", "x-tags": "Doe, John" },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      headers: { "x-ids": [1], "x-flags": [true], "x-tags": ["Doe, John"] },
    });
  });

  it("keeps a single HTTP-date header as one item", async () => {
    const response = await commaJoinedHeaderRouter.fetch(
      new Request("https://example.com/comma-joined-header-array-parameters", {
        headers: {
          "x-ids": "1",
          "x-flags": "true",
          "x-tags": "a",
          "x-dates": "Wed, 21 Oct 2015 07:28:00 GMT",
        },
      }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      headers: {
        "x-ids": [1],
        "x-flags": [true],
        "x-tags": ["a"],
        "x-dates": ["2015-10-21T07:28:00.000Z"],
      },
    });
  });

  it("does not split a comma-joined query parameter", async () => {
    const response = await arrayParametersRouter.fetch(new Request("https://example.com/array-parameters?ids=1,2"));

    expect(response.status).toBe(400);
  });

  it("rejects an empty item in a comma-joined header", async () => {
    const response = await commaJoinedHeaderRouter.fetch(
      new Request("https://example.com/comma-joined-header-array-parameters", {
        headers: { "x-ids": "1,,2", "x-flags": "true", "x-tags": "a" },
      }),
    );
    const resp = await response.json();

    expect(response.status).toBe(400);
    expect(resp.errors[0].path).toEqual(["headers", "x-ids", "1"]);
  });
});
