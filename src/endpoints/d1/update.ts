import type { InputValidationException } from "../../exceptions";
import type { Filters, Logger, O, UpdatedData, UpdateFilters } from "../types";
import { UpdateEndpoint } from "../update";
import {
  buildPrimaryKeyFilters,
  buildWhereClause,
  getD1Binding,
  handleDbError,
  validateColumnName,
  validateTableName,
} from "./base";

/**
 * D1-specific UpdateEndpoint implementation.
 * Provides automatic UPDATE operations with SQL injection prevention.
 */
export class D1UpdateEndpoint<HandleArgs extends Array<object> = Array<object>> extends UpdateEndpoint<HandleArgs> {
  /** Name of the D1 database binding in the worker environment. Defaults to "DB" */
  dbName = "DB";
  /** Optional logger for debugging and error tracking */
  logger?: Logger;
  /** Custom error messages for UNIQUE constraint violations. Keys are constraint names (e.g., "users.email") */
  constraintsMessages: Record<string, InputValidationException> = {};
  /** Values that getUpdatedData() only copied from the stored row, because the request does not set these fields */
  private copiedValues: Record<string, unknown> = {};

  /**
   * Gets the D1 database binding from the worker environment.
   * @returns D1Database instance
   * @throws ApiException if binding is not defined or is not a D1 binding
   */
  getDBBinding(): D1Database {
    return getD1Binding((args) => this.params.router.getBindings(args), this.args, this.dbName);
  }

  /**
   * Gets the list of valid column names from the model schema.
   * @returns Array of valid column names
   */
  protected getValidColumns(): string[] {
    return Object.keys(this.meta.model.schema.shape);
  }

  /**
   * Builds safe filters that only apply to primary keys.
   * @param filters - Filters object containing all filter conditions
   * @returns SafeFilters with validated conditions and parameters
   */
  protected getSafeFilters(filters: Filters) {
    return buildPrimaryKeyFilters(filters, this.meta.model.primaryKeys, this.getValidColumns());
  }

  /**
   * Fetches the existing object before update.
   * @param filters - Filter conditions for finding the object
   * @returns The existing record or null if not found
   */
  override async getObject(filters: Filters): Promise<Record<string, unknown> | null> {
    const tableName = validateTableName(this.meta.model.tableName);
    const safeFilters = this.getSafeFilters(filters);
    const whereClause = buildWhereClause(safeFilters.conditions);

    const sql = `SELECT * FROM ${tableName} ${whereClause} LIMIT 1`;

    if (this.logger) {
      this.logger.debug?.(`[D1UpdateEndpoint] getObject SQL: ${sql}`);
    }

    const oldObj = await this.getDBBinding()
      .prepare(sql)
      .bind(...safeFilters.conditionsParams)
      .all();

    if (!oldObj.results || oldObj.results.length === 0) {
      return null;
    }

    return oldObj.results[0] as O<typeof this._meta>;
  }

  /**
   * Merges the fields set by the request into the stored row, and remembers which values were only copied from it.
   * @param oldObj - The existing record
   * @returns The complete record, as before() receives it
   */
  override async getUpdatedData(oldObj: O<typeof this._meta>): Promise<UpdatedData> {
    const { updatedData: requestData } = await super.getUpdatedData({});

    this.copiedValues = Object.fromEntries(Object.entries(oldObj).filter(([key]) => !(key in requestData)));

    return {
      updatedData: { ...oldObj, ...requestData },
    };
  }

  /**
   * Checks whether a value is still the copy made by getUpdatedData(). Writing it back would undo a change that
   * another request made to this field since the row was read. Objects may have been modified in place by before(),
   * so they never count as unchanged.
   */
  private isUnchangedCopy(field: string, value: unknown, oldObj: Record<string, unknown>): boolean {
    return (
      field in this.copiedValues &&
      Object(value) !== value &&
      value === this.copiedValues[field] &&
      value === oldObj[field]
    );
  }

  /**
   * Updates a record in the database.
   * @param _oldObj - The existing record (for reference)
   * @param filters - Filter conditions and data to update
   * @returns The updated record
   * @throws ApiException on database errors
   */
  override async update(_oldObj: O<typeof this._meta>, filters: UpdateFilters): Promise<O<typeof this._meta>> {
    const tableName = validateTableName(this.meta.model.tableName);
    const validColumns = this.getValidColumns();
    const safeFilters = this.getSafeFilters(filters);
    const whereClause = buildWhereClause(safeFilters.conditions);

    // Filter updatedData to only include columns defined in the schema.
    // SELECT * may return DB columns not present in the Zod schema (e.g., internal columns),
    // and attempting to SET those would fail validateColumnName().
    const validUpdateData = Object.entries(filters.updatedData).filter(([key]) => validColumns.includes(key));
    // Leave out the fields that nobody changed, so that they keep the value they have in the database now
    const changedData = validUpdateData.filter(([key, value]) => !this.isUnchangedCopy(key, value, _oldObj));
    // Only this write follows getUpdatedData(): a later call to update() must write everything it is given
    this.copiedValues = {};

    // If no fields to update, return the existing object unchanged
    const [firstField] = validUpdateData;
    if (!firstField) {
      return _oldObj as O<typeof this._meta>;
    }

    // Validate and build SET clause, with proper parameter indices (starting after condition params)
    const assignments = changedData.map(
      ([col], i) => `${validateColumnName(col, validColumns)} = ?${safeFilters.conditionsParams.length + i + 1}`,
    );
    if (assignments.length === 0) {
      // Nothing changed: still run the statement, for its triggers and for the current row that it returns
      const column = validateColumnName(firstField[0], validColumns);
      assignments.push(`${column} = ${column}`);
    }
    const setClause = assignments.join(", ");
    const updateValues = changedData.map(([, value]) => value);

    const sql = `UPDATE ${tableName} SET ${setClause} ${whereClause} RETURNING *`;

    if (this.logger) {
      this.logger.debug?.(`[D1UpdateEndpoint] update SQL: ${sql}`);
    }

    try {
      const obj = await this.getDBBinding()
        .prepare(sql)
        .bind(...safeFilters.conditionsParams, ...updateValues)
        .all();

      const result = obj.results[0] as O<typeof this._meta>;

      if (this.logger) {
        this.logger.log(`Successfully updated record in ${tableName}`);
      }

      return result;
    } catch (e: unknown) {
      handleDbError(e, this.constraintsMessages, this.logger, `update ${tableName}`);
    }
  }
}
