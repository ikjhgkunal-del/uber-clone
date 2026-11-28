export async function dropTestDatabase(admin, database) {
  if (!/^uber_(?:notification|payment|ride)_test_[a-f0-9]{32}$/.test(database))
    throw new Error(
      "Refusing to drop a database outside the disposable test namespace",
    );
  // pool.end() can complete just before PostgreSQL observes the disconnect.
  // Wait for closure rather than forcibly terminating retiring connections.
  for (let attempt = 0; ; attempt++) {
    try {
      await admin.query('DROP DATABASE "' + database + '"');
      return;
    } catch (error) {
      if (error.code !== "55006" || attempt >= 4) throw error;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
}
