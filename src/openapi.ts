import { OpenApiGeneratorV3, OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import { dump } from "js-yaml";
import * as z from "zod";
import { isOpenAPIRouteClass, type OpenAPIRoute, type PrevalidatedData } from "./route";
import type { OpenAPIRouteSchema, RouteOptions, RouterOptions } from "./types";
import { getReDocUI, getSwaggerUI } from "./ui";
import { validateBasePath } from "./utils";
import { OpenAPIRegistryMerger } from "./zod/registry";

export type OpenAPIRouterType<M> = {
  original: M;
  options: RouterOptions;
  registry: OpenAPIRegistryMerger;
  // oxlint-disable-next-line typescript/no-explicit-any -- public API, consumers index into the generated document freely (e.g. `schema.paths["/x"].get`)
  schema: any;
};

/**
 * A route handler function after an {@link OpenAPIRoute} class has been bound to a router.
 */
export type RouteHandler = (...args: Array<object>) => Promise<Response>;

/**
 * Shape of a chanfana-wrapped router when it is nested inside another one.
 */
export type NestedRouter = {
  options?: RouterOptions;
  registry: OpenAPIRegistryMerger;
  fetch: unknown;
  generatedOperationIds?: unknown;
};

/**
 * Symbol that tags the marker returned by `chanfanaValidator()`. Uses the global symbol registry so that markers
 * keep working when more than one copy of chanfana is loaded.
 */
export const CHANFANA_VALIDATOR: unique symbol = Symbol.for("chanfana.validator");

/**
 * Checks whether a handler is the marker returned by `chanfanaValidator()`.
 */
export function isValidatorMarker(value: unknown): boolean {
  return typeof value === "function" && Reflect.get(value, CHANFANA_VALIDATOR) === true;
}

/** Identity of a route registration that uses a validator marker, compared by reference. */
export type ValidatorRegistration = Record<never, never>;

/**
 * Valid HTTP methods for OpenAPI routes.
 * These are the standard methods supported by the OpenAPI specification.
 */
export type HttpMethod = "get" | "head" | "post" | "put" | "delete" | "patch";

/**
 * Matches a path parameter (`:id`), including an optional Hono regex constraint (`:id{[0-9]+}`).
 * The constraint can contain one level of nested braces, like `:code{[a-z]{2}}`.
 */
const PATH_PARAM_PATTERN = /:(\w+)(?:\{(?:[^{}]|\{[^{}]*\})*\})?/g;

/**
 * Replaces every BigInt nested in plain objects and arrays with its decimal string.
 * The input is never mutated: only the parts that contain a BigInt are copied, everything else is returned as is.
 */
function stringifyBigInts(value: unknown): unknown {
  if (typeof value === "bigint") {
    return value.toString();
  }

  if (Array.isArray(value)) {
    const items = value.map(stringifyBigInts);
    return items.some((item, index) => !Object.is(item, value[index])) ? items : value;
  }

  // Leave class instances (like a Date used as a default) to the serializers
  if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const entries = Object.entries(value).map(([key, item]) => ({ key, item, converted: stringifyBigInts(item) }));
    return entries.some(({ item, converted }) => !Object.is(item, converted))
      ? Object.fromEntries(entries.map(({ key, converted }) => [key, converted]))
      : value;
  }

  return value;
}

/**
 * Handles the generation of OpenAPI schema and serves the documentation UI.
 *
 * Paths defined with `x-ignore: true` in their `OpenAPIRouteSchema`
 * will be excluded from the generated OpenAPI specification by the CLI tool.
 */
export class OpenAPIHandler {
  // oxlint-disable-next-line typescript/no-explicit-any -- public back-compat, consumers access members of the underlying router
  router: any;
  options: RouterOptions;
  registry: OpenAPIRegistryMerger;

  /** OperationIds already registered on this router, used to keep generated ids unique. */
  private usedOperationIds: Set<string> = new Set();

  /** Generated operationIds mapped to their registered route, so they can be renamed when an explicit id claims them. */
  private generatedOperationIds: Map<string, { path: string; method?: string; operationId?: string }> = new Map();

  allowedMethods: string[] = ["get", "head", "post", "put", "delete", "patch"];

  /**
   * Route options built for routes registered with a validator marker, mapped to a token that is unique to the route
   * registration. The bound marker and the endpoint handler of the same registration share the token, see
   * {@link OpenAPIHandler.bindValidator}.
   */
  protected validatorRegistrations: WeakMap<RouteOptions, ValidatorRegistration> = new WeakMap();

  /**
   * When true, the underlying router handles base path prefixing for route
   * registration (e.g. Hono's basePath()). Doc route paths will be registered
   * without the base prefix since the router adds it automatically.
   * The base is still used for schema generation and HTML references.
   *
   * This is a getter (not a field) so that subclass overrides take effect
   * even when accessed during the base class constructor (createDocsRoutes).
   */
  protected get routerHandlesBasePrefix(): boolean {
    return false;
  }

  /**
   * Hook for adapters to wrap route handler functions.
   * Called for each OpenAPIRoute handler during route registration.
   * The base implementation returns the handler as-is.
   * Subclasses (e.g. HonoOpenAPIHandler) can override this to add
   * error conversion or other adapter-specific behavior.
   */
  protected wrapHandler(handler: RouteHandler): RouteHandler {
    return handler;
  }

  constructor(router: unknown, options?: RouterOptions) {
    if (!router) {
      throw new Error("Router is required");
    }

    if (options?.base) {
      validateBasePath(options.base);
    }

    this.router = router;
    this.options = options || {};
    this.registry = new OpenAPIRegistryMerger();

    this.createDocsRoutes();
  }

  /**
   * Creates the documentation routes for Swagger UI, ReDoc, and OpenAPI JSON/YAML.
   * Respects the base path configuration for consistent URL generation.
   */
  createDocsRoutes() {
    const base = this.options?.base || "";
    const openapiUrl = this.options?.openapi_url || "/openapi.json";

    // When routerHandlesBasePrefix is true (e.g. Hono with basePath()),
    // the router adds the base prefix to routes automatically, so we skip it
    // in route registration paths. The full base+url is still used in HTML
    // content so the browser can resolve the correct URL.
    const routeBase = this.routerHandlesBasePrefix ? "" : base;

    const docsDisabled = this.options?.docs_url === null;
    const redocDisabled = this.options?.redoc_url === null;
    const openapiDisabled = this.options?.openapi_url === null;

    // Note: /docs and /redocs routes intentionally don't use routeBase.
    // When routerHandlesBasePrefix is true (Hono), the router's basePath()
    // already prefixes all registered routes automatically. When false
    // (itty-router), doc routes have never been prefixed with base — this
    // is pre-existing behavior. Only openapi.json/yaml use routeBase because
    // itty-router needs the explicit prefix for schema endpoints.

    // Swagger UI docs route
    if (!docsDisabled && !openapiDisabled) {
      const docsPath = this.options?.docs_url || "/docs";
      this.router.get(docsPath, () => {
        return new Response(getSwaggerUI(base + openapiUrl), {
          headers: {
            "content-type": "text/html; charset=UTF-8",
          },
          status: 200,
        });
      });
    }

    // ReDoc docs route
    if (!redocDisabled && !openapiDisabled) {
      const redocPath = this.options?.redoc_url || "/redocs";
      this.router.get(redocPath, () => {
        return new Response(getReDocUI(base + openapiUrl, this.options.redoc_options), {
          headers: {
            "content-type": "text/html; charset=UTF-8",
          },
          status: 200,
        });
      });
    }

    // OpenAPI JSON and YAML endpoints
    if (!openapiDisabled) {
      // JSON endpoint
      this.router.get(routeBase + openapiUrl, () => {
        return new Response(JSON.stringify(this.getGeneratedSchema()), {
          headers: {
            "content-type": "application/json",
          },
          status: 200,
        });
      });

      // YAML endpoint - use proper regex to only replace trailing .json
      const yamlUrl = openapiUrl.replace(/\.json$/, ".yaml");
      this.router.get(routeBase + yamlUrl, () => {
        return new Response(dump(this.getGeneratedSchema()), {
          headers: {
            "content-type": "text/yaml;charset=UTF-8",
          },
          status: 200,
        });
      });
    }
  }

  /**
   * Generates the OpenAPI schema document from registered routes.
   * @returns The complete OpenAPI specification object
   */
  getGeneratedSchema() {
    const GeneratorClass = this.options?.openapiVersion === "3" ? OpenApiGeneratorV3 : OpenApiGeneratorV31;
    const generator = new GeneratorClass(this.registry.definitions);

    const document = generator.generateDocument({
      openapi: this.options?.openapiVersion === "3" ? "3.0.3" : "3.1.0",
      info: {
        version: this.options?.schema?.info?.version || "1.0.0",
        title: this.options?.schema?.info?.title || "OpenAPI",
        ...this.options?.schema?.info,
      },
      ...this.options?.schema,
    });

    // Neither JSON nor YAML can represent a BigInt, so values like the default of `z.bigint().default(5n)` are
    // documented as decimal strings, matching the `string` type that `z.bigint()` is documented with
    return stringifyBigInts(document) as typeof document;
  }

  /**
   * Registers a nested router and merges its OpenAPI registry.
   * @param params - Nested router parameters
   * @returns Array containing the nested router's fetch handler
   */
  registerNestedRouter(params: { method: string; nestedRouter: NestedRouter; path?: string | undefined }) {
    // Only overwrite the path if the nested router doesn't have a base already
    const path = params.nestedRouter.options?.base
      ? undefined
      : params.path
        ? this.normalizePath(params.path)
        : undefined;

    const nestedIds = params.nestedRouter.generatedOperationIds;
    const nestedGeneratedIds: ReadonlySet<string> = nestedIds instanceof Set ? nestedIds : new Set();
    const start = this.registry._definitions.length;
    this.registry.merge(params.nestedRouter.registry, path);

    for (const definition of this.registry._definitions.slice(start)) {
      if (definition.type === "route") {
        const operationId = definition.route.operationId;
        this.claimOperationId(definition.route, operationId !== undefined && nestedGeneratedIds.has(operationId));
      }
    }

    return [params.nestedRouter.fetch];
  }

  /**
   * Parses a route path, applying base path and converting to OpenAPI format.
   * @param path - The route path to parse
   * @returns The parsed and formatted path
   */
  parseRoute(path: string): string {
    // OpenAPI paths must start with "/"; an empty result means the root route
    return this.normalizePath(path) || "/";
  }

  /**
   * Applies the base path, strips double and trailing slashes, and converts parameters to OpenAPI format.
   * @param path - The route path to normalize
   * @returns The normalized path, or an empty string for the root route
   */
  private normalizePath(path: string): string {
    return ((this.options.base || "") + path)
      .replaceAll(/\/+(\/|$)/g, "$1") // strip double & trailing slash
      .replaceAll(PATH_PARAM_PATTERN, "{$1}"); // convert parameters into openapi compliant, dropping regex constraints
  }

  /**
   * Sanitizes an operationId to ensure it's valid for OpenAPI.
   * @param operationId - The raw operationId
   * @returns A sanitized operationId
   */
  private sanitizeOperationId(operationId: string): string {
    return (
      operationId
        .replace(/[{}]/g, "") // Remove curly braces
        .replace(/\/+/g, "_") // Replace slashes with underscores
        .replace(/^_+|_+$/g, "") // Trim leading/trailing underscores
        .replace(/_+/g, "_") || // Collapse multiple underscores
      "root"
    ); // Fallback for empty result
  }

  /**
   * Returns the first candidate operationId that is not registered yet,
   * appending a numeric suffix when every candidate is taken.
   * @param candidates - Preferred operationIds, in order
   * @returns A unique operationId
   */
  private uniqueOperationId(candidates: string[]): string {
    for (const candidate of candidates) {
      if (!this.usedOperationIds.has(candidate)) {
        return candidate;
      }
    }

    const base = candidates[candidates.length - 1] ?? "";
    let suffix = 2;
    while (this.usedOperationIds.has(`${base}_${suffix}`)) {
      suffix++;
    }
    return `${base}_${suffix}`;
  }

  /**
   * Records the operationId of a registered route, resolving collisions with routes registered before it.
   * Explicit ids take precedence: a generated id is renamed when an explicit id claims it,
   * and two explicit ids sharing a value only produce a warning.
   * @param route - The route definition stored in the registry
   * @param isGenerated - Whether the route's operationId was generated by chanfana
   */
  private claimOperationId(route: { path: string; method?: string; operationId?: string }, isGenerated: boolean) {
    const operationId = route.operationId;
    if (!operationId) {
      return;
    }

    if (!this.usedOperationIds.has(operationId)) {
      this.usedOperationIds.add(operationId);
      if (isGenerated) {
        this.generatedOperationIds.set(operationId, route);
      }
      return;
    }

    if (isGenerated) {
      this.renameGeneratedOperationId(route);
      return;
    }

    const generatedRoute = this.generatedOperationIds.get(operationId);
    if (generatedRoute === undefined) {
      console.warn(
        `chanfana: operationId "${operationId}" is used by more than one route (${route.method} ${route.path}), operationIds should be unique`,
      );
      return;
    }

    // The explicit id keeps its value, the route that had it generated gets a new one
    this.generatedOperationIds.delete(operationId);
    this.renameGeneratedOperationId(generatedRoute);
  }

  /**
   * Gives a route with a generated operationId a new unique, path-based operationId.
   * @param route - The route definition stored in the registry
   */
  private renameGeneratedOperationId(route: { path: string; method?: string; operationId?: string }) {
    const operationId = this.uniqueOperationId([this.sanitizeOperationId(`${route.method}_${route.path}`)]);
    route.operationId = operationId;
    this.usedOperationIds.add(operationId);
    this.generatedOperationIds.set(operationId, route);
  }

  /**
   * Registers a route with the OpenAPI registry.
   * @param params - Route registration parameters
   * @returns Array of wrapped handlers
   */
  registerRoute(params: { method: string; path: string; handlers: unknown[]; doRegister?: boolean }): unknown[] {
    const parsedRoute = this.parseRoute(params.path);

    const urlParams = Array.from(
      ((this.options.base || "") + params.path).matchAll(PATH_PARAM_PATTERN),
      (m) => m[1] ?? "",
    );

    const validatorIndex = this.findValidatorMarker(params.method, params.path, params.handlers);

    let schema: OpenAPIRouteSchema | undefined;
    let namedOperationId: string | undefined;

    for (const handler of params.handlers) {
      if (isValidatorMarker(handler)) {
        continue;
      }

      if (typeof handler === "function" && handler.name) {
        namedOperationId = this.sanitizeOperationId(`${params.method}_${handler.name}`);
      }

      if (isOpenAPIRouteClass(handler)) {
        // Only route info is needed to build the schema, the instance is never executed
        schema = new handler({
          route: parsedRoute,
          urlParams: urlParams,
        } as RouteOptions).getSchemaZod();
        break;
      }
    }

    // Fall back to the path when the handler name is missing or already used by another route,
    // so that every operation keeps a unique operationId
    const pathOperationId = this.sanitizeOperationId(`${params.method}_${parsedRoute}`);
    const operationId = this.uniqueOperationId(
      namedOperationId === undefined ? [pathOperationId] : [namedOperationId, pathOperationId],
    );

    const isGeneratedOperationId = !schema?.operationId;

    if (schema === undefined) {
      // No schema for this route, try to guess the parameters
      schema = {
        operationId: operationId,
        responses: {
          200: {
            description: "Successful response.",
          },
        },
      };

      if (urlParams.length > 0) {
        schema.request = {
          params: z.object(Object.fromEntries(urlParams.map((item) => [item, z.string()]))),
        };
      }
    } else {
      // Schema was provided in the endpoint
      if (!schema.operationId) {
        if (this.options?.generateOperationIds === false) {
          throw new Error(`Route ${params.path} doesn't have operationId set!`);
        }
        schema.operationId = operationId;
      }
    }

    if (params.doRegister === undefined || params.doRegister) {
      this.registry.registerPath({
        ...schema,
        // @ts-expect-error - method type is more restrictive in the library
        method: params.method,
        path: parsedRoute,
      });
      const definition = this.registry._definitions[this.registry._definitions.length - 1];
      if (definition) {
        this.claimOperationId(definition.route, isGeneratedOperationId);
      }
    }

    const registration: ValidatorRegistration | undefined = validatorIndex === -1 ? undefined : {};
    const endpoint = params.handlers.find(isOpenAPIRouteClass);

    return params.handlers.map((handler) => {
      if (registration && endpoint && isValidatorMarker(handler)) {
        return this.bindValidator(() => new endpoint(this.buildRouteOptions(parsedRoute, urlParams, registration)));
      }

      if (isOpenAPIRouteClass(handler)) {
        const fn: RouteHandler = (...args) =>
          new handler(this.buildRouteOptions(parsedRoute, urlParams, registration)).execute(...args);
        return this.wrapHandler(fn);
      }

      return handler;
    });
  }

  /**
   * Finds the validator marker in a route's handlers, checking that there is at most one, and that the route ends
   * with a single endpoint class placed after it.
   * @returns The index of the marker, or -1 when the route doesn't use one
   * @throws Error when the marker is used more than once, or the route doesn't end with exactly one endpoint class
   */
  private findValidatorMarker(method: string, path: string, handlers: unknown[]): number {
    const markerIndexes: number[] = [];
    for (const [index, handler] of handlers.entries()) {
      if (isValidatorMarker(handler)) {
        markerIndexes.push(index);
      }
    }

    const markerIndex = markerIndexes[0];
    if (markerIndex === undefined) {
      return -1;
    }

    const route = `${method.toUpperCase()} ${path}`;
    if (markerIndexes.length > 1) {
      throw new Error(`chanfanaValidator() can only be used once per route (${route})`);
    }

    const endpointCount = handlers.filter(isOpenAPIRouteClass).length;
    if (endpointCount > 1) {
      throw new Error(`chanfanaValidator() routes must have a single OpenAPIRoute endpoint class (${route})`);
    }

    if (endpointCount === 0 || !isOpenAPIRouteClass(handlers[handlers.length - 1])) {
      throw new Error(
        `chanfanaValidator() must be placed before an OpenAPIRoute endpoint class, as the last handler (${route})`,
      );
    }

    return markerIndex;
  }

  /**
   * Hook for adapters to turn the `chanfanaValidator()` marker into a middleware that validates the request
   * ahead of the endpoint. Only Hono supports it, the base implementation throws at route registration.
   * @param _createEndpoint - Creates an instance of the route's endpoint, with the same options as the endpoint handler
   */
  protected bindValidator(_createEndpoint: () => OpenAPIRoute): unknown {
    throw new Error("chanfanaValidator() is only supported with fromHono()");
  }

  /**
   * Hook for adapters to hand data validated earlier in the request to the endpoint, so it isn't validated twice.
   * The base implementation returns undefined (nothing was validated ahead of the endpoint).
   * @param _args - Handler arguments
   * @param _route - The endpoint instance that is about to run
   */
  getPrevalidatedData(_args: unknown[], _route: OpenAPIRoute): PrevalidatedData | undefined {
    return undefined;
  }

  /**
   * Reads the JSON request body for validation.
   * @param args - Handler arguments
   * @param _route - The endpoint instance reading the body
   */
  readJsonBody(args: unknown[], _route: OpenAPIRoute): Promise<unknown> {
    return this.getRequest(args).json();
  }

  /**
   * Builds the options passed to an {@link OpenAPIRoute} instance for a registered route.
   */
  private buildRouteOptions(route: string, urlParams: string[], registration?: ValidatorRegistration): RouteOptions {
    const options: RouteOptions = {
      router: this,
      route,
      urlParams,
      raiseOnError: this.options?.raiseOnError,
      validateResponse: this.options?.validateResponse,
      raiseUnknownParameters: this.options?.raiseUnknownParameters,
      passthroughErrors: this.options?.passthroughErrors,
    };
    if (registration) {
      this.validatorRegistrations.set(options, registration);
    }
    return options;
  }

  /**
   * Handles common proxy properties for the wrapped router.
   * Provides access to isChanfana flag, original router, schema, and registry.
   */
  handleCommonProxy(_target: unknown, prop: string | symbol, ..._args: unknown[]) {
    // This is a hack to allow older versions of wrangler to use this library
    // https://github.com/cloudflare/workers-sdk/issues/5420
    if (prop === "middleware") {
      return [];
    }

    if (prop === "isChanfana") {
      return true;
    }
    if (prop === "original") {
      return this.router;
    }
    if (prop === "schema") {
      return this.getGeneratedSchema();
    }
    if (prop === "registry") {
      return this.registry;
    }
    if (prop === "options") {
      return this.options;
    }
    if (prop === "generatedOperationIds") {
      return new Set(this.generatedOperationIds.keys());
    }

    return undefined;
  }

  /**
   * Gets the Request object from handler arguments.
   * Must be implemented by subclasses.
   * @param _args - Handler arguments
   */
  getRequest(_args: unknown[]): Request {
    throw new Error("getRequest not implemented");
  }

  /**
   * Gets URL parameters from handler arguments.
   * Must be implemented by subclasses.
   * @param _args - Handler arguments
   */
  // oxlint-disable-next-line typescript/no-explicit-any -- public back-compat, consumers access bindings/params without narrowing
  getUrlParams(_args: unknown[]): Record<string, any> {
    throw new Error("getUrlParams not implemented");
  }

  /**
   * Gets environment bindings from handler arguments.
   * Must be implemented by subclasses.
   * @param _args - Handler arguments
   */
  // oxlint-disable-next-line typescript/no-explicit-any -- public back-compat, consumers access bindings/params without narrowing
  getBindings(_args: unknown[]): Record<string, any> {
    throw new Error("getBindings not implemented");
  }
}
