interface Database {
  sync (): Promise<void>
}

export async function migrate (db: Database): Promise<void> {
  await db.sync()
}
