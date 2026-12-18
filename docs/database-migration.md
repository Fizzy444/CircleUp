# Existing development database migration

The original database provisioner and migrations were never applied from this workspace. Fresh installations use seven new databases and the combined Core initial migration. Existing PostgreSQL volumes do not automatically rerun initialization scripts.

For an environment previously using the former `identity_groups` and `rules_admin` databases or the un-suffixed domain databases, coordinate a migration with Member 4 before changing credentials or service configuration.

1. Inventory all databases, roles, applied migrations, extensions, row counts, and active clients. Preserve the existing Git baseline containing the original migrations.
2. Take consistent `pg_dump` backups for each database and role metadata using `pg_dumpall --globals-only`. Restore backups to an isolated instance and verify schema, constraints and representative row counts before continuing.
3. Provision seven new databases and independent roles on the target instance. Apply the combined Core initial migration to an empty `core_db`, and the original unchanged migrations to the six new service databases. Keep the prior database and migration history available for recovery and audit.
4. Import the old identity/group tables into Core first, followed by rule and administration tables. Preserve UUIDs exactly. Check that rule, report, audit and moderation actor IDs match existing users before inserting; resolve or quarantine orphan references under an approved policy. Keep source dumps and original migration histories intact. Import other domain data unchanged, preserving UUID references and timestamps.
5. Validate row counts, foreign keys, unique constraints, external reference resolution, PostGIS queries, and application health. Compare data checksums and smoke test reads in an isolated environment.
6. Schedule a maintenance window, stop writes, repeat the consistent backup and copy any final data, then switch application connection strings. Retain source databases and the ability to revert the connection strings until the team approves retirement. Any destructive cleanup requires explicit approval after verified backups.

No existing database is reset or modified by the refactor.
