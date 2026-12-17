# chanfana

## 3.7.1

### Patch Changes

- [#412](https://github.com/cloudflare/chanfana/pull/412) [`01d2fdf`](https://github.com/cloudflare/chanfana/commit/01d2fdf75b9b8cd7accc6dfa40e8c6b6cefdbe7f) Thanks [@G4brym](https://github.com/G4brym)! - Update dependencies to their latest versions: `@asteasolutions/zod-to-openapi` to `^9.3.0`, `js-yaml` to `^5.6.0` and `openapi3-ts` to `^4.6.3`.

- [#404](https://github.com/cloudflare/chanfana/pull/404) [`0a12be0`](https://github.com/cloudflare/chanfana/commit/0a12be04d82c5aaef42eedf860401bab0ba1ae2e) Thanks [@kwy404](https://github.com/kwy404)! - Drop Hono regex constraints from path parameters in the OpenAPI schema, so a route like `/posts/:id{[0-9]+}` is documented as `/posts/{id}` instead of `/posts/{id}{[0-9]+}`. Generated operationIds for these routes no longer include the regex either.
  
  This is a visible change in generated schemas for routes with a regex constraint: their path keys and generated operationIds change (for example `get_posts_id[0-9]+` becomes `get_posts_id`). Explicit `operationId` values are kept. Two routes that differ only in the regex, like `/posts/:id{[0-9]+}` and `/posts/:id{[a-z]+}`, now map to the same OpenAPI path and method, so only the one registered last is documented.

- [#408](https://github.com/cloudflare/chanfana/pull/408) [`5670524`](https://github.com/cloudflare/chanfana/commit/5670524f30c1ff8e328f2dfbb40386d4a13691ef) Thanks [@JuneauBeanLogan](https://github.com/JuneauBeanLogan)! - Remove unused `yargs-parser` production dependency.

- [#409](https://github.com/cloudflare/chanfana/pull/409) [`7e9099a`](https://github.com/cloudflare/chanfana/commit/7e9099acec03450f40f0e2259804c2b6f7f7f28e) Thanks [@JuneauBeanLogan](https://github.com/JuneauBeanLogan)! - Improve Zod v4 tree-shaking by switching runtime `src/` imports to `import * as z from "zod"` and passing `{ ZodType: z.ZodType }` to `extendZodWithOpenApi()`.

## 3.7.0

### Minor Changes

- [#397](https://github.com/cloudflare/chanfana/pull/397) [`de33f22`](https://github.com/cloudflare/chanfana/commit/de33f228aa56bcf1c8c5d1d26b5dc42aa698dc7a) Thanks [@G4brym](https://github.com/G4brym)! - Upgrade the bundled documentation page from Redoc 2.1.5 to Redoc 3.1.0, loading the pinned CDN bundle as an ES module with updated subresource integrity.
  
  Redoc 3 changes the documentation layout, deep links, and supported configuration options. Update `redoc_options` using the Redoc migration guide: https://redocly.com/docs/redoc/config-migration. For example, `disable-search` was removed, `hide-download-button` became `hide-download-buttons`, and `json-sample-expand-level` became `json-samples-expand-level`. Legacy options are passed through without translation.
  
  Disable Redoc telemetry by default. To enable it explicitly, set `redoc_options: { "disable-telemetry": false }` or pass the same option to `getReDocUI()`.

### Patch Changes

- [#397](https://github.com/cloudflare/chanfana/pull/397) [`de33f22`](https://github.com/cloudflare/chanfana/commit/de33f228aa56bcf1c8c5d1d26b5dc42aa698dc7a) Thanks [@G4brym](https://github.com/G4brym)! - Bump Swagger UI to 5.35.0

## 3.6.0

### Minor Changes

- [#388](https://github.com/cloudflare/chanfana/pull/388) [`f4ee2aa`](https://github.com/cloudflare/chanfana/commit/f4ee2aaed542e34d33e7653b4152f9c5c7f143e4) Thanks [@rafamolina1](https://github.com/rafamolina1)! - Allow configuring ReDoc HTML attributes through `redoc_options` on Hono and itty-router adapters and an optional second argument to `getReDocUI()`, including `show-extensions` filters.

- [#386](https://github.com/cloudflare/chanfana/pull/386) [`43307ee`](https://github.com/cloudflare/chanfana/commit/43307ee2c14749a08d4c254a947de228ea98b4ce) Thanks [@G4brym](https://github.com/G4brym)! - Preserve Hono RPC route types in `fromHono()`. Routes chained on the Hono router now infer their `hc` client input (`param`, `query`, `header`, `json`) and per-status JSON output (typed as serialized JSON, like `c.json()`) from the endpoint's `schema`, so `hc<typeof routes>` from `hono/client` is fully typed. Nested routers mounted with `.route()` also keep their route types. Type-only change, no runtime behavior changes.

- [#389](https://github.com/cloudflare/chanfana/pull/389) [`bcdac3a`](https://github.com/cloudflare/chanfana/commit/bcdac3a589b3bdf1f4f01e24eef045133ccdc158) Thanks [@G4brym](https://github.com/G4brym)! - Add `chanfanaValidator()`, an opt-in marker that gives Hono route middleware the endpoint's validated request data ([#84](https://github.com/cloudflare/chanfana/issues/84)).
  
  Place it before the endpoint class in a `fromHono()` route, and middleware after it can read the validated, typed data with `c.req.valid("json" | "query" | "param" | "header")`:
  
  ```ts
  openapi.post("/users", authMw, chanfanaValidator(), emailCheckMw, CreateUser);
  ```
  
  The request is validated once, at the marker, against the endpoint's schema, and the endpoint reuses that data. Invalid requests get the same `400` response as before, through the same `handleError()`, `passthroughErrors` and `onError` handling. Routes without the marker are unchanged.
  
  Route registrations on `fromHono()` are now also typed when middleware come before the endpoint class (`openapi.get(path, authMw, Endpoint)`, which previously needed a cast, [#273](https://github.com/cloudflare/chanfana/issues/273)), for up to 5 middleware. `all()` now also registers routes where middleware come before the endpoint class. The new `OpenAPIRouteHonoValidatedInput` type gives the Hono `Input` added by the marker.

- [#384](https://github.com/cloudflare/chanfana/pull/384) [`b5edbda`](https://github.com/cloudflare/chanfana/commit/b5edbdae0866511afc5fb715e01e97da60f76a8d) Thanks [@G4brym](https://github.com/G4brym)! - Stop treating `ZodError`s thrown from `handle()` as request validation errors ([#166](https://github.com/cloudflare/chanfana/issues/166)).
  
  Previously, any `z.ZodError` thrown inside `handle()` (for example from parsing a database row or an upstream response with Zod) was turned into a `400` response with code `7001`, exposing internal schema details as if the client had sent an invalid request. Now only request-validation `ZodError`s (`getValidatedData()` / `validateRequest()`) are automatically converted into `400` / `7001` responses; explicitly thrown chanfana exceptions (such as `InputValidationException`, including the D1 constraint mappings) are unchanged. Any other `ZodError` is treated like an unknown error: chanfana re-throws it to the router (itty-router's `catch`, or Hono's `onError` as a raw `ZodError` instead of an `HTTPException`), which typically returns a `500`. Note that itty-router's default `AutoRouter` `catch` still includes the error message in its `500` body; use a custom `catch` if you need to hide it. The exported `formatChanfanaError()` helper now returns `null` for a raw `ZodError`. Request validation responses are unchanged.
  
  To keep the old behavior for a route, convert the error yourself, either where you parse or in the `handleError()` hook:
  
  ```ts
  import { InputValidationException, MultiException } from "chanfana";
  
  protected handleError(error: unknown): unknown {
    if (error instanceof z.ZodError) {
      return new MultiException(
        error.issues.map((issue) => new InputValidationException(issue.message, issue.path.map(String))),
      );
    }
    return error;
  }
  ```

### Patch Changes

- [#382](https://github.com/cloudflare/chanfana/pull/382) [`53b09ec`](https://github.com/cloudflare/chanfana/commit/53b09ec1fd8af88a98e30dbd2d9ac61ce076b603) Thanks [@kwy404](https://github.com/kwy404)! - Coerce each item of array query, path and header parameters with the array element type, so schemas like `z.number().array()` or `z.array(z.boolean())` accept `?ids=1&ids=2` instead of failing with "expected number, received string". Array elements declared with `z.coerce.*` or `.catch()` now get the same pre-coercion as scalar parameters, for example `z.array(z.coerce.boolean())` reads `false` as `false`, and `z.coerce.number().array()` rejects hex, binary and blank items like scalar `z.coerce.number()` already does.

- [#391](https://github.com/cloudflare/chanfana/pull/391) [`55ce314`](https://github.com/cloudflare/chanfana/commit/55ce31472128065cdbfee96cf05566d8e749502c) Thanks [@G4brym](https://github.com/G4brym)! - Respect `maxPerPage` in `ListEndpoint` `per_page` validation and OpenAPI output. `maxPerPage` (default 100) and a new `defaultPerPage` (default 20) are now declared on `ListEndpoint` and inherited by `D1ListEndpoint`, so raising `maxPerPage` allows larger pages instead of returning a 400, and the documented `maximum` matches the configured limit. The default page size is capped at `maxPerPage`. Note: endpoints that lower `maxPerPage` below 100 now reject larger `per_page` values with a 400 instead of silently clamping them.

## 3.5.0

### Minor Changes

- [#379](https://github.com/cloudflare/chanfana/pull/379) [`3c021fd`](https://github.com/cloudflare/chanfana/commit/3c021fd10b9ba2a19be1c679ad02a432ac99d9d1) Thanks [@G4brym](https://github.com/G4brym)! - Align error responses with the Cloudflare API response guidelines.
  
  Visible by default:
  
  - Error responses formatted by chanfana now always return `result: null` instead of `result: {}`. Clients that check `result` for truthiness or expect it to be an object may be affected.
  - JSON responses (including `openapi.json`) use `content-type: application/json`; the `;charset=UTF-8` suffix was dropped.
  
  Additions:
  
  - Exceptions accept an optional `documentation_url` (class property or `{ documentation_url }` constructor option, which takes precedence) that is included in each error object and documented in `schema()` when set on the class.
  - New exported `ApiErrorObject` type describes the objects returned by `buildResponse()`.

### Patch Changes

- [#373](https://github.com/cloudflare/chanfana/pull/373) [`71cb068`](https://github.com/cloudflare/chanfana/commit/71cb068a9d2ecd8f6f0ebc67f059e78442e7be9d) Thanks [@kwy404](https://github.com/kwy404)! - Document a route registered at `/` under the `/` path in the generated OpenAPI schema. It was listed under an empty path, which is not a valid OpenAPI path.
  
  This is a visible change in generated schemas: if you relied on the `""` path key (e.g. in snapshots or client generators), you will now see `/`. Root routes of nested routers are documented at the mount path, without a trailing slash.

- [#379](https://github.com/cloudflare/chanfana/pull/379) [`3c021fd`](https://github.com/cloudflare/chanfana/commit/3c021fd10b9ba2a19be1c679ad02a432ac99d9d1) Thanks [@G4brym](https://github.com/G4brym)! - Build with `exactOptionalPropertyTypes` and `noPropertyAccessFromIndexSignature`, and replace several unchecked casts with type guards. `handleDbError()` now accepts `unknown` errors (non-`Error` values are wrapped). No runtime behavior changes for valid inputs; `hono.on(method, path, Endpoint)` now throws the "single method+path" error early when `path` is not a string.

## 3.4.2

### Patch Changes

- [#371](https://github.com/cloudflare/chanfana/pull/371) [`85a1a96`](https://github.com/cloudflare/chanfana/commit/85a1a96d4e537f7ea171f8c57527923435c000c1) Thanks [@kwy404](https://github.com/kwy404)! - Leave missing request headers out of the validated data, so headers declared with `.optional()` or `.default()` no longer fail with a 400 when the client does not send them.

## 3.4.1

### Patch Changes

- [#366](https://github.com/cloudflare/chanfana/pull/366) [`c2ffa90`](https://github.com/cloudflare/chanfana/commit/c2ffa9052f85e4a093973abebf5dab8375ce5cb3) Thanks [@G4brym](https://github.com/G4brym)! - Bump production dependencies: `@asteasolutions/zod-to-openapi` to v9 (adds `z.guid()`, `z.cidrv4()`, `z.cidrv6()`, `z.base64url()`, `z.iso.time()` and `z.iso.duration()` format support and fixes nested discriminated union mappings), `js-yaml` to v5, `openapi3-ts` to 4.6.2 and `zod` to 4.6.7.

- [#358](https://github.com/cloudflare/chanfana/pull/358) [`2cd8804`](https://github.com/cloudflare/chanfana/commit/2cd880499dccc2a6f9d89ba43b2f5f348cc1adec) Thanks [@kwy404](https://github.com/kwy404)! - Use `defaultOrderBy` as the default `order_by` value in list endpoints instead of always defaulting to the first entry of `orderByFields`.

- [#367](https://github.com/cloudflare/chanfana/pull/367) [`b3747f7`](https://github.com/cloudflare/chanfana/commit/b3747f7fe77481dbf449cc3d252504c8fd021c86) Thanks [@G4brym](https://github.com/G4brym)! - Improve typings by replacing most internal `any` usages with precise types or `unknown`, without changing the public API
  
  - Router adapters accept `OpenAPIRouteClass` (any `OpenAPIRoute` subclass, exported together with an `isOpenAPIRouteClass()` helper) in place of `typeof OpenAPIRoute<any>`
  - `getRequest()` adapter helpers now return `Request`
  - Parameters of `coerceInputs()`, `jsonResp()`, `getD1Binding()`, `Logger` and exception `path` arguments are widened to `unknown`-based types that accept the same inputs as before
  - Optional properties of `RequestTypes`, `RouteOptions` and `retryAfter` explicitly allow `undefined`, improving compatibility with `exactOptionalPropertyTypes`

- [#360](https://github.com/cloudflare/chanfana/pull/360) [`ace6b43`](https://github.com/cloudflare/chanfana/commit/ace6b43ee9dc9d62ef1fbd3f2899ae3d82b33288) Thanks [@RaphaelFakhri](https://github.com/RaphaelFakhri)! - Keep generated operationIds unique when endpoint classes share a name. A route whose class name is already used by another route now falls back to a path-based operationId, so Swagger UI no longer runs the wrong endpoint.
  
  Explicit `operationId` values take precedence: when one matches an id that was generated for an earlier route, the earlier route is given a new path-based id instead. Two explicit `operationId` values that collide are kept as-is and a warning is logged. Routes from nested routers are checked against the parent router too, so sub-routers reusing a class name no longer produce duplicate ids. Because collisions are resolved as routes are registered, a generated id can depend on registration order.

## 3.4.0

### Minor Changes

- [#349](https://github.com/cloudflare/chanfana/pull/349) [`98a3ba0`](https://github.com/cloudflare/chanfana/commit/98a3ba006798c0fbf7df859de68f558f8fedcdec) Thanks [@G4brym](https://github.com/G4brym)! - Refresh dependency security, reproducible CI installs, and explicit test tooling.

### Patch Changes

- [#347](https://github.com/cloudflare/chanfana/pull/347) [`deb4a5d`](https://github.com/cloudflare/chanfana/commit/deb4a5d8538e811dfdcf07d0b1ad3bbc993df91c) Thanks [@G4brym](https://github.com/G4brym)! - Preserve the fetched object when preparing update data for lifecycle hooks.

- [#346](https://github.com/cloudflare/chanfana/pull/346) [`7f1f15a`](https://github.com/cloudflare/chanfana/commit/7f1f15a8c7e7cf5adfb6fd8d4d3074fe435764b9) Thanks [@winklemad](https://github.com/winklemad)! - Reject partially numeric query, path, and header parameters instead of silently accepting their numeric prefix.

## 3.3.0

### Minor Changes

- [#316](https://github.com/cloudflare/chanfana/pull/316) [`d30cc36`](https://github.com/cloudflare/chanfana/commit/d30cc3662db1b6152f01e1b296cde294cc67939c) Thanks [@G4brym](https://github.com/G4brym)! - Add customizable pagination and ordering parameter names to ListEndpoint via `pageFieldName`, `perPageFieldName`, `orderByFieldName`, and `orderByDirectionFieldName` class properties.

  **Breaking change for subclasses overriding `optionFields`:** `optionFields` is now a computed getter derived from the four `*FieldName` properties. Subclasses that previously overrode `optionFields` directly should instead override the individual field name properties.

- [#317](https://github.com/cloudflare/chanfana/pull/317) [`39c89d2`](https://github.com/cloudflare/chanfana/commit/39c89d29e7ff28f5c9ce8c3b76540450d7461818) Thanks [@G4brym](https://github.com/G4brym)! - Add `validateResponse` router option to validate and sanitize response bodies against their Zod schemas at runtime.

  When enabled, responses are parsed through `z.object().parseAsync()`, which strips unknown fields and validates required fields/types. This prevents accidental data leaks (e.g., internal fields like `passwordHash` reaching the client) and catches handler bugs where the response doesn't match the declared schema.

  ```typescript
  const router = fromHono(app, { validateResponse: true });
  ```

  **Behavior:**

  - Plain object responses are validated against the `200` response schema
  - `Response` objects with `application/json` content are cloned, validated, and reconstructed with corrected headers
  - Non-JSON responses and responses without a matching Zod schema are passed through unchanged
  - Validation failures return `500 Internal Server Error` (code `7013`) and log the full error via `console.error`

  **New exports:**

  - `ResponseValidationException` — thrown when a handler's response doesn't match its declared schema (status 500, code 7013, `isVisible: false`)

- [#315](https://github.com/cloudflare/chanfana/pull/315) [`47d304a`](https://github.com/cloudflare/chanfana/commit/47d304a3ff48740344aaf1f50979fb7c9ab111ca) Thanks [@G4brym](https://github.com/G4brym)! - Add `SerializerContext` parameter to auto endpoint serializer function, providing access to filters and options for context-aware serialization.

  The serializer signature changes from `(obj: object) => object` to `(obj: object, context?: SerializerContext) => object`. The `SerializerContext` type contains:

  - `filters` — `Array<FilterCondition>`: the active filter conditions for the current request
  - `options` — pagination and ordering options (`page`, `per_page`, `order_by`, `order_by_direction`)

  **Context passed per endpoint type:**

  | Endpoint                            | Context                |
  | ----------------------------------- | ---------------------- |
  | `ListEndpoint` / `ReadEndpoint`     | `{ filters, options }` |
  | `UpdateEndpoint` / `DeleteEndpoint` | `{ filters }`          |
  | `CreateEndpoint`                    | `{ filters: [] }`      |

  ```typescript
  const meta = {
    model: {
      schema: UserSchema,
      primaryKeys: ["id"],
      tableName: "users",
      serializer: (obj: any, context?: SerializerContext) => {
        const hasRoleFilter = context?.filters?.some((f) => f.field === "role");
        // Conditionally include fields based on active filters
        return hasRoleFilter ? obj : omit(obj, ["role"]);
      },
    },
  };
  ```

  **New exports:**

  - `SerializerContext` — type for the serializer's second parameter

### Patch Changes

- [#335](https://github.com/cloudflare/chanfana/pull/335) [`028c256`](https://github.com/cloudflare/chanfana/commit/028c2562e6ab0531dd2648a556042445398896da) Thanks [@andrewheberle](https://github.com/andrewheberle)! - Fix: Error from Zod transform is returning 500 instead of 400

- [#328](https://github.com/cloudflare/chanfana/pull/328) [`662ff72`](https://github.com/cloudflare/chanfana/commit/662ff7259819b1ba1038219a4331c69322989c8c) Thanks [@G4brym](https://github.com/G4brym)! - Include CHANGELOG.md in the npm package so AI agents and tools can read the project's change history. Also add a changelog page to the documentation site.

## 3.2.1

### Patch Changes

- [#325](https://github.com/cloudflare/chanfana/pull/325) [`c182e59`](https://github.com/cloudflare/chanfana/commit/c182e594258b306da2a03fdd076f73b1ee0326be) Thanks [@G4brym](https://github.com/G4brym)! - Export `OrderByDirection` type alias (`"asc" | "desc"`) so consumers can import it directly instead of inlining literal unions

- [#325](https://github.com/cloudflare/chanfana/pull/325) [`c182e59`](https://github.com/cloudflare/chanfana/commit/c182e594258b306da2a03fdd076f73b1ee0326be) Thanks [@G4brym](https://github.com/G4brym)! - Add `passthroughErrors` option to bypass chanfana's error handling and let errors propagate raw to the framework's error handler

  ```typescript
  import { Hono } from "hono";
  import { fromHono, ApiException } from "chanfana";
  import { ZodError } from "zod";

  const app = new Hono();

  app.onError((err, c) => {
    // Errors arrive as raw exceptions — no HTTPException wrapping
    if (err instanceof ApiException) {
      return c.json(
        { ok: false, code: err.code, message: err.message },
        err.status as any
      );
    }
    if (err instanceof ZodError) {
      return c.json({ ok: false, validationErrors: err.issues }, 400);
    }
    return c.json({ ok: false, message: "Internal Server Error" }, 500);
  });

  const openapi = fromHono(app, { passthroughErrors: true });
  ```

## 3.2.0

### Minor Changes

- [#314](https://github.com/cloudflare/chanfana/pull/314) [`2408999`](https://github.com/cloudflare/chanfana/commit/24089994dab32ee4a94162f64ff030dc65684ca1) Thanks [@G4brym](https://github.com/G4brym)! - Add `tags` support to auto endpoint `_meta` for OpenAPI tag grouping

- [#323](https://github.com/cloudflare/chanfana/pull/323) [`d9b7297`](https://github.com/cloudflare/chanfana/commit/d9b7297632f8fc552f18225aab0e61272cde94d7) Thanks [@G4brym](https://github.com/G4brym)! - Add `handleError` hook, `defaultOrderByDirection`, fix validation error format and D1 update with extra columns

  - Add `handleError(error)` protected method on `OpenAPIRoute` to transform errors before chanfana formats them. Enables custom error wrapping (e.g., bypassing chanfana's formatter to use Hono's `onError`).
  - Add `defaultOrderByDirection` property to `ListEndpoint` (defaults to `"asc"`). Allows configuring the default sort direction when `orderByFields` is used.
  - **Breaking:** Validation errors from `validateRequest()` now return `InputValidationException` format instead of raw Zod issues. This makes the actual response match the OpenAPI schema that chanfana documents. If you parse validation error responses, update your code to use the new shape:

    **Before:**

    ```json
    {
      "errors": [
        {
          "code": "invalid_type",
          "expected": "string",
          "received": "number",
          "message": "Invalid input: expected string, received number",
          "path": ["body", "name"]
        }
      ],
      "success": false,
      "result": {}
    }
    ```

    **After:**

    ```json
    {
      "errors": [
        {
          "code": 7001,
          "message": "Invalid input: expected string, received number",
          "path": ["body", "name"]
        }
      ],
      "success": false,
      "result": {}
    }
    ```

    Key differences: `code` is now the numeric `7001` (was a string like `"invalid_type"`), and Zod-specific fields (`expected`, `received`) are no longer included.

  - `D1UpdateEndpoint.update()` now automatically filters `updatedData` to only include columns defined in the Zod schema. Previously, DB tables with extra columns not in the schema would cause `validateColumnName()` to throw.

## 3.1.0

### Minor Changes

- [#297](https://github.com/cloudflare/chanfana/pull/297) [`59df713`](https://github.com/cloudflare/chanfana/commit/59df713db890e9f37ae53a87202359d9f2b0c12d) Thanks [@G4brym](https://github.com/G4brym)! - ### Breaking Changes

  - **Parameter helper functions removed** — `Str()`, `Num()`, `Int()`, `Bool()`, `DateTime()`, `DateOnly()`, `Email()`, `Uuid()`, `Hostname()`, `Ipv4()`, `Ipv6()`, `Ip()`, `Regex()`, `Enumeration()`, and `convertParams()` have been removed. Use native Zod schemas directly (e.g., `Str()` → `z.string()`, `Email()` → `z.email()`, `DateTime()` → `z.iso.datetime()`)
  - **Legacy type support removed** — `legacyTypeIntoZod`, `Arr()`, and `Obj()` are no longer exported. `contentJson()` now requires a Zod schema instead of plain objects
  - **D1 endpoint error messages sanitized** — Database errors no longer expose internal details. Use the `constraintsMessages` property to map constraint violations to user-friendly errors
  - **D1 delete/update restricted to primary key filters** — Only filters matching `primaryKeys` are used in WHERE clauses for security
  - **D1 `per_page` capped at 100** — Configurable via `maxPerPage` class property
  - **`raiseUnknownParameters` now enforced** — Was previously accepted but not functional; now active

  ### New Features

  - **10 new exception classes** — `UnauthorizedException` (401), `ForbiddenException` (403), `MethodNotAllowedException` (405), `ConflictException` (409), `UnprocessableEntityException` (422), `TooManyRequestsException` (429), `InternalServerErrorException` (500), `BadGatewayException` (502), `ServiceUnavailableException` (503), `GatewayTimeoutException` (504)
  - **D1 SQL injection prevention utilities** — New `d1/base.ts` module with `validateSqlIdentifier()`, `validateTableName()`, `validateColumnName()`, `buildSafeFilters()`, `buildPrimaryKeyFilters()`, `getD1Binding()`, `handleDbError()`, and query clause builders. All exported from `chanfana`
  - **`Retry-After` HTTP header** — Automatically set on responses for `TooManyRequestsException` and `ServiceUnavailableException` when `retryAfter` is provided
  - **`getUnvalidatedData()`** — New method on `OpenAPIRoute` to access raw request data before Zod applies defaults/transformations, useful for partial updates with Zod 4
  - **Hono `basePath()` auto-detection** — Chanfana now detects Hono's `basePath()` automatically; passing both `basePath()` and `base` option now throws a descriptive error
  - **Hono error flow** — Errors now flow through Hono's `app.onError` as `HTTPException` instances instead of being caught internally

  ### Bug Fixes

  - **D1: Prevent unscoped DELETE/UPDATE** — `buildPrimaryKeyFilters()` throws when no primary key filters match
  - **D1: Fix shared exception instances** — `handleDbError()` clones constraint exceptions instead of re-throwing the same object
  - **D1: Fix empty update producing invalid SQL** — Returns existing object when no fields to update
  - **D1: Read endpoint uses primary key filters** — Consistent with delete/update behavior
  - **D1: Delete uses shared `handleDbError`** — Consistent error handling and `constraintsMessages` support
  - **D1: Escape LIKE wildcards** — `%` and `_` in search values no longer cause unintended pattern matching
  - **D1: Column names validated against model schema** — Only fields defined in the Zod schema are accepted in SQL queries
  - **Schema generation errors propagate** — No longer silently swallowed
  - **CreateEndpoint response schema** — Fixed reference from status 200 to 201
  - **Falsy default values** — `0`, `false`, and `""` are now correctly applied as defaults
  - **BigInt coercion** — Uses `BigInt()` directly instead of `parseInt()` to avoid precision loss
  - **Boolean coercion null guard** — Prevents errors when coercing null values to boolean
  - **HEAD requests** — No longer attempt to parse request body
  - **YAML URL generation** — Only replaces trailing `.json` in URL
  - **ApiException import** — Changed from `import type` to value import for proper `instanceof` checks
  - **ReadEndpoint & ListEndpoint response schema** — Added `InputValidationException` to documented 400 responses
  - **Removed dead code** — `handleValidationError()` and `D1EndpointConfig` interface removed

  ### Improvements

  - **D1 parallel queries** — List endpoint runs data and count queries concurrently with `Promise.all()`
  - **Configurable `maxPerPage`** — `D1ListEndpoint.maxPerPage` is a class property that can be overridden
  - **Normalized ORDER BY direction** — Returns lowercase `"asc"`/`"desc"` for consistency
  - **`sanitizeOperationId()`** — Ensures operationIds are valid by removing special characters
  - **Router constructor validation** — `OpenAPIHandler` throws if router argument is missing
  - **Comprehensive JSDoc** — Added to all exception classes, D1 endpoint methods, and OpenAPI handler methods
  - **Error responses include `result: {}`** — Consistent shape with success responses

- [#306](https://github.com/cloudflare/chanfana/pull/306) [`9470a04`](https://github.com/cloudflare/chanfana/commit/9470a045434b95f36e25d9650461b90e25c8cf74) Thanks [@G4brym](https://github.com/G4brym)! - ### Hono `basePath()` support

  Chanfana now properly handles Hono's `basePath()` for route matching, OpenAPI schema generation, and documentation URLs.

  **New features:**

  - **Auto-detection of Hono's `basePath()`**: When a Hono instance is created with `basePath()` (e.g., `new Hono().basePath("/api")`), Chanfana automatically detects the base path and uses it for schema generation and doc routes. No need to pass `base` separately.
  - **`base` option applies `basePath()` for Hono**: Using `fromHono(new Hono(), { base: "/api" })` now calls Hono's `basePath()` internally, so routes actually match at the prefixed path — not just in the OpenAPI schema.
  - **`options` exposed via proxy**: The router proxy now exposes the `options` property for runtime access to the configured `RouterOptions`.

  **New validations:**

  - **Combining `basePath()` and `base` throws an error**: Using both Hono's `basePath()` and chanfana's `base` option (e.g., `fromHono(new Hono().basePath("/api"), { base: "/v1" })`) now throws a descriptive error with migration guidance.
  - **Base path format validation**: The `base` option must start with `/` and must not end with `/`. Invalid formats now throw a clear error.

  **Bug fixes:**

  - Fixed a stale reference in nested route handling where routes were registered on the original Hono instance instead of the based router.

  **No changes to itty-router behavior.**

- [`b671b4d`](https://github.com/cloudflare/chanfana/commit/b671b4dd45919dbafb4e8c8228162a210651868c) Thanks [@G4brym](https://github.com/G4brym)! - ### Hono error handler integration

  Chanfana errors (validation errors, API exceptions) now flow through Hono's `onError` handler automatically when using `fromHono()`. Previously, these errors were caught internally and formatted into responses before Hono could see them.

  **How it works:**

  The Hono adapter converts chanfana errors into Hono `HTTPException` instances with the same JSON response body chanfana normally produces. This means:

  - Hono's `onError` handler receives the error for logging, monitoring, or custom formatting
  - If no `onError` is configured, Hono's default handler calls `HTTPException.getResponse()` and returns the formatted response as usual — no behavior change for users without `onError`
  - Unknown errors (not ZodError or ApiException) propagate as-is without wrapping

  **Usage:**

  ```typescript
  import { fromHono } from "chanfana";
  import { Hono } from "hono";
  import { HTTPException } from "hono/http-exception";

  const app = new Hono();
  const openapi = fromHono(app);

  app.onError((err, c) => {
    console.error("Caught:", err);
    if (err instanceof HTTPException) {
      return err.getResponse();
    }
    return c.json({ error: "Internal Server Error" }, 500);
  });
  ```

  **No changes to itty-router behavior.**

  **Implementation details:**

  - Added `wrapHandler()` hook to `OpenAPIHandler` base class for adapter-specific handler wrapping
  - `HonoOpenAPIHandler` overrides `wrapHandler()` to convert errors to `HTTPException` via dynamic import (no runtime cost for itty-router users)
  - Extracted `formatChanfanaError()` utility for consistent error formatting across code paths

### Patch Changes

- [#312](https://github.com/cloudflare/chanfana/pull/312) [`1b889cf`](https://github.com/cloudflare/chanfana/commit/1b889cf76b0cb26058c0b353db40f182a3e19265) Thanks [@G4brym](https://github.com/G4brym)! - Include source code, AI coding skills, and documentation in the npm package so AI tools can browse implementation details after installing chanfana. Added `llms.txt` as a lightweight entry point following the llmstxt.org convention.
