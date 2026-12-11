// Read by sequelize-cli through .sequelizerc. It takes the credentials from
// the environment so no secret lives in the repo.
const CONNECTION = { use_env_variable: 'DATABASE_URL', dialect: 'postgres' }

// sequelize-cli picks the entry that matches NODE_ENV.
export = {
  development: CONNECTION
  , test: CONNECTION
  , production: CONNECTION
}
