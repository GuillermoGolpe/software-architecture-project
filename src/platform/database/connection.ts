import { Sequelize } from 'sequelize'

// Lets a module receive the connection without importing the ORM, which only
// its persistence adapters may do (ADR-0002).
export type Database = Sequelize

// The one connection pool of the process. Its size is set per process, so
// the processes of PM2 together do not exhaust the connections of Postgres
// (ADR-0005). Schema changes go through migrations, never through sync()
// (ADR-0002).
export function createDatabase (url: string, poolMax: number): Sequelize {
  return new Sequelize(url, {
    dialect: 'postgres'
    , logging: false
    , pool: { max: poolMax }
  })
}
