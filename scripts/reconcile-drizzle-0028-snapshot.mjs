import { readFile, writeFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';

const root = process.cwd();
const drizzle = join(root, 'drizzle');
const meta = join(drizzle, 'meta');
const journalPath = join(meta, '_journal.json');
const migrationPath = join(drizzle, '0028_election_entitlements.sql');
const previousSnapshotPath = join(meta, '0027_snapshot.json');

const names = (await (await import('node:fs/promises')).readdir(drizzle))
  .filter((name) => /^0029_.+\.sql$/.test(name));
if (names.length === 0) {
  console.log('No generated 0029 migration; Drizzle snapshot is already aligned.');
  process.exit(0);
}
if (names.length !== 1) throw new Error('Expected exactly one generated 0029 migration.');

const generatedSqlPath = join(drizzle, names[0]);
const generatedSnapshotPath = join(meta, '0029_snapshot.json');
const targetSnapshotPath = join(meta, '0028_snapshot.json');

const [generatedSql, migrationSql, generatedSnapshotText, previousSnapshotText, journalText] =
  await Promise.all([
    readFile(generatedSqlPath, 'utf8'),
    readFile(migrationPath, 'utf8'),
    readFile(generatedSnapshotPath, 'utf8'),
    readFile(previousSnapshotPath, 'utf8'),
    readFile(journalPath, 'utf8'),
  ]);

const snapshot = JSON.parse(generatedSnapshotText);
const previousSnapshot = JSON.parse(previousSnapshotText);
const journal = JSON.parse(journalText);

if (snapshot.prevId !== previousSnapshot.id) {
  throw new Error('Generated snapshot does not descend from migration 0027 snapshot.');
}
if (journal.entries.at(-1)?.idx !== 29 || journal.entries.at(-1)?.tag !== names[0].replace(/\.sql$/, '')) {
  throw new Error('Generated journal does not end with the expected temporary 0029 entry.');
}
if (!journal.entries.some((entry) => entry.idx === 28 && entry.tag === '0028_election_entitlements')) {
  throw new Error('Migration journal does not contain the applied migration 0028.');
}

// The generated 0029 is only a duplicate Drizzle representation of the
// already-applied 0028 schema. Verify the new tables, indexes and election
// classification are already declared by 0028 before adopting its snapshot.
const createdTables = [...generatedSql.matchAll(/CREATE TABLE "([^"]+)"/g)].map((m) => m[1]);
const createdIndexes = [...generatedSql.matchAll(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/g)].map((m) => m[1]);
const addedColumn = /ALTER TABLE "elections" ADD COLUMN "election_kind"/.test(generatedSql);
const addedCheck = /ADD CONSTRAINT "elections_election_kind_check"/.test(generatedSql);

for (const table of createdTables) {
  if (!new RegExp('CREATE TABLE\\s+' + table + '\\b').test(migrationSql)) {
    throw new Error(`Generated table ${table} is not present in migration 0028.`);
  }
}
for (const index of createdIndexes) {
  if (!migrationSql.includes(index)) {
    throw new Error(`Generated index ${index} is not present in migration 0028.`);
  }
}
if (addedColumn && !/ADD COLUMN election_kind/.test(migrationSql)) {
  throw new Error('Generated election_kind column is not present in migration 0028.');
}
if (addedCheck && !migrationSql.includes('elections_election_kind_check')) {
  throw new Error('Generated election_kind check is not present in migration 0028.');
}
if (/\\b(DROP TABLE|DROP COLUMN|TRUNCATE|DELETE FROM)\\b/i.test(generatedSql)) {
  throw new Error('Generated migration contains destructive SQL; refusing snapshot reconciliation.');
}
if (createdTables.length !== 4 || createdIndexes.length !== 8 || !addedColumn || !addedCheck) {
  throw new Error('Generated migration shape differs from the reviewed migration 0028 schema.');
}

journal.entries = journal.entries.filter((entry) => entry.idx <= 28);
await writeFile(journalPath, JSON.stringify(journal, null, 2) + '\\n');
await rename(generatedSnapshotPath, targetSnapshotPath);
await unlink(generatedSqlPath);

console.log('Reconciled the generated Drizzle snapshot as migration 0028; no new SQL migration was created.');
