import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_items_hold" AS ENUM('rights', 'consent', 'scope', 'other');
  CREATE TYPE "public"."enum__items_v_version_hold" AS ENUM('rights', 'consent', 'scope', 'other');
  ALTER TABLE "items" ADD COLUMN "hold" "enum_items_hold";
  ALTER TABLE "items" ADD COLUMN "hold_note" varchar;
  ALTER TABLE "_items_v" ADD COLUMN "version_hold" "enum__items_v_version_hold";
  ALTER TABLE "_items_v" ADD COLUMN "version_hold_note" varchar;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "items" DROP COLUMN "hold";
  ALTER TABLE "items" DROP COLUMN "hold_note";
  ALTER TABLE "_items_v" DROP COLUMN "version_hold";
  ALTER TABLE "_items_v" DROP COLUMN "version_hold_note";
  DROP TYPE "public"."enum_items_hold";
  DROP TYPE "public"."enum__items_v_version_hold";`)
}
