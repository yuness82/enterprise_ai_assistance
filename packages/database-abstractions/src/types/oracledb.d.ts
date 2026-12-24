declare module 'oracledb' {
  namespace oracledb {
    export type BindParameters = unknown[] | Record<string, unknown>;
    export interface Connection {
      execute<T = Record<string, unknown>>(
        sql: string,
        bindParams?: BindParameters,
        options?: Record<string, unknown>,
      ): Promise<{ rows?: T[]; rowsAffected?: number }>;
      close(): Promise<void>;
    }
    export interface Pool {
      getConnection(): Promise<Connection>;
      close(drainTime?: number): Promise<void>;
    }
  }
  const oracledb: {
    OUT_FORMAT_OBJECT: number;
    createPool(config: Record<string, unknown>): Promise<oracledb.Pool>;
  };
  export default oracledb;
}
