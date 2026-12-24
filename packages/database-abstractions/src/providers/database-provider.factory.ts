import { DatabaseEngine } from '@enterprise-ai/shared-types';
import { IDatabaseProvider } from '../interfaces/database-provider.interface';
import { MySQLProvider } from './mysql.provider';
import { OracleProvider } from './oracle.provider';
import { PostgreSQLProvider } from './postgresql.provider';
import { SQLServerProvider } from './mssql.provider';

export class DatabaseProviderFactory {
  static create(engine: DatabaseEngine): IDatabaseProvider {
    switch (engine) {
      case DatabaseEngine.POSTGRES:
        return new PostgreSQLProvider();
      case DatabaseEngine.MSSQL:
        return new SQLServerProvider();
      case DatabaseEngine.ORACLE:
        return new OracleProvider();
      case DatabaseEngine.MYSQL:
        return new MySQLProvider();
      default:
        throw new Error(`Unsupported database engine: ${String(engine)}`);
    }
  }
}
