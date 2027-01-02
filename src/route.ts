import { extendZodWithOpenApi } from "@asteasolutions/zod-to-openapi";
import * as z from "zod";
import { InputValidationException, MultiException, ResponseValidationException } from "./exceptions";
import { coerceInputs } from "./parameters";
import type { AnyZodObject, OpenAPIRouteSchema, RouteOptions, ValidatedData } from "./types";
import { formatChanfanaError, jsonResp } from "./utils";

// Pass only `{ ZodType }` instead of the full `z` namespace object so bundlers (esbuild/Wrangler,
// Rollup/Rolldown, Webpack) can tree-shake unused Zod schemas, JSON Schema helpers, and locales.
// `@asteasolutions/zod-to-openapi` only accesses `zod.ZodType.prototype.openapi`.
extendZodWithOpenApi({ ZodType: z.ZodType } as Parameters<typeof extendZodWithOpenApi>[0]);

/** Raw request data collected before Zod validation, see {@link OpenAPIRoute.getUnvalidatedData}. */
export type UnvalidatedData = {
  params?: Record<string, unknown> | null;
  query?: Record<string, unknown>;
  headers?: Record<string, unknown>;
  body?: unknown;
};

/** Request data validated ahead of an endpoint, used by execute() to skip validating the same request twice. */
export type PrevalidatedData = {
  // oxlint-disable-next-line typescript/no-explicit-any -- mirrors the public `validatedData` cache
  validatedData: any;
  unvalidatedData: UnvalidatedData | undefined;
};

/**
 * Base class for all OpenAPI route handlers.
 * Provides request validation, error handling, and response formatting.
 *
 * @template HandleArgs - Router handler arguments type
 */
// oxlint-disable-next-line typescript/no-explicit-any -- default keeps `this.args[0].env`-style access working for untyped subclasses
export class OpenAPIRoute<HandleArgs extends Array<object> = any> {
  /**
   * The main handler method to be implemented by subclasses.
   * @param _args - Handler arguments (context, request, etc. depending on router)
   * @returns Response object or plain object (will be auto-converted to JSON)
   */
  handle(..._args: unknown[]): Response | Promise<Response> | object | Promise<object> {
    throw new Error("Method not implemented.");
  }

  static isRoute = true;

  /** Args the execute() was called with */
  args: HandleArgs;
  /** Cache for validated data - prevents re-validation on multiple calls */
  // oxlint-disable-next-line typescript/no-explicit-any -- public back-compat, consumers read the cached data without narrowing
  validatedData: any = undefined;
  /** Cache for raw request data before Zod applies defaults/transformations */
  unvalidatedData: UnvalidatedData | undefined = undefined;
  /** Route configuration options */
  params: RouteOptions;
  /** OpenAPI schema definition for this route */
  schema: OpenAPIRouteSchema = {};

  constructor(params: RouteOptions) {
    this.params = params;
    this.args = [] as unknown as HandleArgs;
  }

  /**
   * Gets validated request data, validating the request if not already done.
   * Results are cached for subsequent calls.
   *
   * @returns Validated data including params, query, headers, and body
   */
  // oxlint-disable-next-line typescript/no-explicit-any -- default keeps the historical untyped result when no schema type is passed
  async getValidatedData<S = any>(): Promise<ValidatedData<S>> {
    const request = this.params.router.getRequest(this.args);

    if (this.validatedData !== undefined) {
      return this.validatedData;
    }

    const data = await this.validateRequest(request);

    this.validatedData = data;
    return data;
  }

  /**
   * Gets raw request data before Zod validation/transformation.
   * Useful for checking which fields were actually sent in the request,
   * especially when using Zod 4 with optional fields that have defaults.
   *
   * @returns Raw request data object
   */
  // oxlint-disable-next-line typescript/no-explicit-any -- public API, consumers use `"field" in raw.body` and similar untyped access
  async getUnvalidatedData(): Promise<any> {
    if (this.unvalidatedData !== undefined) {
      return this.unvalidatedData;
    }

    const request = this.params.router.getRequest(this.args);
    const schema: OpenAPIRouteSchema = this.getSchemaZod();
    const unvalidatedData: UnvalidatedData = {};

    if (schema.request?.params) {
      // Hono leaves out an optional path parameter (/posts/:id?) that is not in the URL, so there can be none at all
      unvalidatedData.params = coerceInputs(this.params.router.getUrlParams(this.args), schema.request?.params) ?? {};
    }

    const { searchParams } = new URL(request.url);
    if (schema.request?.query) {
      const queryParams = coerceInputs(searchParams, schema.request.query);
      unvalidatedData.query = queryParams ?? {};
    }

    if (schema.request?.headers) {
      const tmpHeaders: Record<string, string> = {};
      const rHeaders = new Headers(request.headers);
      for (const header of Object.keys((schema.request.headers as AnyZodObject).shape)) {
        // Leave missing headers out, like missing query parameters, so optional and default schemas apply
        const value = rHeaders.get(header);
        if (value !== null) {
          tmpHeaders[header] = value;
        }
      }
      unvalidatedData.headers = coerceInputs(tmpHeaders, schema.request.headers as AnyZodObject) ?? {};
    }

    // Only parse body for non-GET/HEAD requests with JSON content
    if (
      !["get", "head"].includes(request.method.toLowerCase()) &&
      schema.request?.body?.content?.["application/json"]?.schema
    ) {
      try {
        const router = this.params.router;
        unvalidatedData.body =
          typeof router?.readJsonBody === "function"
            ? await router.readJsonBody(this.args, this)
            : await request.json();
      } catch (_e) {
        // JSON parse error - store empty body and let Zod validation handle required fields
        unvalidatedData.body = {};
      }
    }

    this.unvalidatedData = unvalidatedData;
    return unvalidatedData;
  }

  /**
   * Returns the OpenAPI schema for this route.
   * Override this method to customize schema properties.
   */
  getSchema(): OpenAPIRouteSchema {
    return this.schema;
  }

  /**
   * Returns the schema with Zod types, adding default response if not provided.
   * Note: This creates a shallow copy - nested objects are still references.
   */
  getSchemaZod(): OpenAPIRouteSchema {
    // Shallow copy - nested objects are still references
    const schema = { ...this.getSchema() };

    if (!schema.responses) {
      // No response was provided in the schema, default to a blank one.
      // The `schema: {}` (plain object, not a ZodType) is intentional:
      // getResponseSchema() relies on the `instanceof z.ZodType` check to
      // skip this default and return undefined, so validateResponse() passes
      // through responses when no real schema is defined.
      schema.responses = {
        "200": {
          description: "Successful response",
          content: {
            "application/json": {
              schema: {},
            },
          },
        },
      };
    }

    return schema;
  }

  /**
   * Hook to transform errors thrown during handle().
   * Override this method to wrap, replace, or re-classify errors before
   * chanfana's default error formatting runs.
   *
   * The returned value is used for all subsequent error handling:
   * - If `raiseOnError` is true, the returned error is re-thrown (e.g. to Hono's onError).
   * - Otherwise, chanfana's `formatChanfanaError` is called on the returned error.
   *
   * @example
   * ```typescript
   * class MyRoute extends OpenAPIRoute {
   *   protected handleError(error: unknown): unknown {
   *     // Wrap ApiExceptions so they bypass chanfana's formatter
   *     // and reach Hono's onError handler directly
   *     if (error instanceof ApiException) {
   *       return new MyCustomError(error);
   *     }
   *     return error;
   *   }
   * }
   * ```
   *
   * @param error - The caught error
   * @returns The error (possibly transformed) to be handled by chanfana.
   *   Should be an Error instance. Returning non-Error values (null, strings, etc.)
   *   may produce confusing stack traces if the error is ultimately re-thrown.
   */
  protected handleError(error: unknown): unknown {
    return error;
  }

  /**
   * Main execution method called by the router.
   * Handles validation, error catching, and response formatting.
   *
   * Caches are reset on each execution to ensure request isolation.
   *
   * @param args - Handler arguments from the router
   * @returns Response object
   */
  // oxlint-disable-next-line typescript/no-explicit-any -- public back-compat, subclass overrides may return non-Response values
  async execute(...args: HandleArgs): Promise<any> {
    // Reset caches for request isolation
    this.validatedData = undefined;
    this.unvalidatedData = undefined;
    this.args = args;

    // Reuse the data validated earlier in this request by a validator middleware (e.g. chanfanaValidator())
    const prevalidated: PrevalidatedData | undefined = this.params?.router?.getPrevalidatedData?.(args, this);
    if (prevalidated) {
      this.validatedData = prevalidated.validatedData;
      this.unvalidatedData = prevalidated.unvalidatedData;
    }

    let resp: unknown;
    try {
      resp = await this.handle(...args);

      if (this.params?.validateResponse) {
        try {
          resp = await this.validateResponse(resp);
        } catch (validationError) {
          console.error("[chanfana] Response validation failed:", validationError);
          throw new ResponseValidationException("Response body does not match schema", { cause: validationError });
        }
      }
    } catch (rawError) {
      return this.handleExecutionError(rawError);
    }

    // Auto-convert plain objects to JSON responses
    if (resp !== null && resp !== undefined && !(resp instanceof Response) && typeof resp === "object") {
      return jsonResp(resp);
    }

    return resp;
  }

  /**
   * Validates the request without calling handle(), so that a middleware can run the validation ahead of the endpoint.
   * Caches are reset first, like in execute(). Validation failures go through the same error handling as execute()
   * (passthroughErrors, handleError(), raiseOnError and the default error response).
   *
   * @param args - Handler arguments from the router
   * @returns The error response when validation fails, or undefined when the request is valid
   */
  async prevalidate(...args: HandleArgs): Promise<Response | undefined> {
    this.validatedData = undefined;
    this.unvalidatedData = undefined;
    this.args = args;

    try {
      await this.getValidatedData();
    } catch (rawError) {
      return this.handleExecutionError(rawError);
    }

    return undefined;
  }

  /**
   * Error handling shared by execute() and prevalidate(): returns the formatted chanfana error response,
   * or re-throws the error when it is unknown or the route is configured to raise errors.
   */
  private handleExecutionError(rawError: unknown): Response {
    if (this.params?.passthroughErrors) {
      throw rawError;
    }

    const e = this.handleError(rawError) ?? rawError;

    if (this.params?.raiseOnError) {
      throw e;
    }

    const errorResponse = formatChanfanaError(e);
    if (errorResponse) {
      return errorResponse;
    }

    throw e;
  }

  /**
   * Finds the Zod schema for a response with the given status code.
   * Falls back to the "default" response if no exact match is found.
   * @param statusCode - HTTP status code to look up
   * @returns Zod schema for the response body, or undefined if not found
   */
  getResponseSchema(statusCode: number): z.ZodType | undefined {
    const schema = this.getSchemaZod();
    const responses = schema.responses;
    if (!responses) {
      return undefined;
    }

    const responseConfig = responses[String(statusCode)] ?? responses["default"];
    if (!responseConfig) {
      return undefined;
    }

    const jsonContent = responseConfig.content?.["application/json"];
    if (!jsonContent?.schema) {
      return undefined;
    }

    // Skip non-Zod schemas (e.g. empty {} from default response)
    const zodSchema = jsonContent.schema;
    if (!(zodSchema instanceof z.ZodType)) {
      return undefined;
    }

    return zodSchema;
  }

  /**
   * Validates a response body against the response schema.
   * For plain objects, parses through Zod to strip unknown fields and validate types.
   * For Response objects with JSON content, clones the body, parses, and reconstructs
   * with corrected headers (Content-Length/Transfer-Encoding are removed).
   * Responses without a matching Zod schema (including non-JSON responses) are passed through unchanged.
   *
   * Note: Body-dependent headers such as ETag or Content-MD5 are preserved from the
   * original response and may become stale after fields are stripped or defaults applied.
   *
   * @param resp - The response from handle()
   * @returns The validated/stripped response
   * @throws ZodError if the response body fails schema validation
   * @throws SyntaxError if a Response claims application/json but the body is not valid JSON
   */
  async validateResponse(resp: unknown): Promise<unknown> {
    if (resp === null || resp === undefined) {
      return resp;
    }

    if (resp instanceof Response) {
      const contentType = resp.headers.get("content-type") || "";
      if (!contentType.includes("application/json")) {
        return resp;
      }

      const responseSchema = this.getResponseSchema(resp.status);
      if (!responseSchema) {
        return resp;
      }

      // Clone before consuming the body stream so the original remains readable on failure
      const cloned = resp.clone();

      let body: unknown;
      try {
        body = await cloned.json();
      } catch (parseError) {
        console.error("[chanfana] Response body is not valid JSON despite content-type header:", parseError);
        throw parseError;
      }

      const parsed = await responseSchema.parseAsync(body);

      // Reconstruct the Response with validated body and original status/headers.
      // Delete Content-Length and Transfer-Encoding since the body size may have changed
      // after stripping unknown fields.
      const newHeaders = new Headers(resp.headers);
      newHeaders.delete("content-length");
      newHeaders.delete("transfer-encoding");
      return new Response(JSON.stringify(parsed), {
        status: resp.status,
        statusText: resp.statusText,
        headers: newHeaders,
      });
    }

    if (typeof resp === "object") {
      // Plain objects are auto-converted to 200 JSON responses
      const responseSchema = this.getResponseSchema(200);
      if (!responseSchema) {
        return resp;
      }

      return await responseSchema.parseAsync(resp);
    }

    return resp;
  }

  /**
   * Validates the incoming request against the schema.
   * @param request - The incoming Request object
   * @returns Validated and typed request data
   * @throws MultiException of InputValidationException if validation fails
   */
  // oxlint-disable-next-line typescript/no-explicit-any -- public back-compat, the validated shape depends on the subclass schema
  async validateRequest(request: Request): Promise<any> {
    const schema: OpenAPIRouteSchema = this.getSchemaZod();

    // Get unvalidated data (this also stores it in this.unvalidatedData)
    const unvalidatedData = await this.getUnvalidatedData();

    const rawSchema: Record<string, z.ZodType> = {};
    if (schema.request?.params) {
      rawSchema["params"] = schema.request.params;
    }
    if (schema.request?.query) {
      rawSchema["query"] = schema.request.query;
    }

    if (schema.request?.headers) {
      rawSchema["headers"] = schema.request.headers as AnyZodObject;
    }

    if (
      !["get", "head"].includes(request.method.toLowerCase()) &&
      schema.request?.body?.content?.["application/json"]?.schema
    ) {
      // Non-Zod (plain OpenAPI) body schemas are not supported for validation
      rawSchema["body"] = schema.request.body.content["application/json"].schema as z.ZodType;
    }

    const validationSchema: z.ZodType =
      this.params?.raiseUnknownParameters === undefined || this.params?.raiseUnknownParameters === true
        ? z.strictObject(rawSchema)
        : z.object(rawSchema);

    try {
      return await validationSchema.parseAsync(unvalidatedData);
    } catch (e) {
      if (e instanceof z.ZodError) {
        throw new MultiException(
          e.issues.map((issue) => new InputValidationException(issue.message, issue.path.map(String))),
        );
      }
      throw e;
    }
  }
}

/**
 * Constructor type of any {@link OpenAPIRoute} subclass, as accepted by the router adapters.
 */
export type OpenAPIRouteClass = typeof OpenAPIRoute<Array<object>>;

/**
 * Checks whether a value is an {@link OpenAPIRoute} subclass (as opposed to a plain handler function).
 */
export function isOpenAPIRouteClass(value: unknown): value is OpenAPIRouteClass {
  return typeof value === "function" && "isRoute" in value && Boolean(value.isRoute);
}
