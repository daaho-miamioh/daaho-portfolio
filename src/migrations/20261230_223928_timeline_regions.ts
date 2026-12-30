import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_items_regions" ADD VALUE 'Vietnam';
  ALTER TYPE "public"."enum_items_regions" ADD VALUE 'Laos';
  ALTER TYPE "public"."enum_items_regions" ADD VALUE 'Cambodia';
  ALTER TYPE "public"."enum_items_regions" ADD VALUE 'Bhutan';
  ALTER TYPE "public"."enum_items_regions" ADD VALUE 'Nepal';
  ALTER TYPE "public"."enum_items_regions" ADD VALUE 'United States';
  ALTER TYPE "public"."enum__items_v_version_regions" ADD VALUE 'Vietnam';
  ALTER TYPE "public"."enum__items_v_version_regions" ADD VALUE 'Laos';
  ALTER TYPE "public"."enum__items_v_version_regions" ADD VALUE 'Cambodia';
  ALTER TYPE "public"."enum__items_v_version_regions" ADD VALUE 'Bhutan';
  ALTER TYPE "public"."enum__items_v_version_regions" ADD VALUE 'Nepal';
  ALTER TYPE "public"."enum__items_v_version_regions" ADD VALUE 'United States';
  ALTER TYPE "public"."enum_events_names_language" ADD VALUE 'en';
  ALTER TYPE "public"."enum_events_regions" ADD VALUE 'Vietnam';
  ALTER TYPE "public"."enum_events_regions" ADD VALUE 'Laos';
  ALTER TYPE "public"."enum_events_regions" ADD VALUE 'Cambodia';
  ALTER TYPE "public"."enum_events_regions" ADD VALUE 'Bhutan';
  ALTER TYPE "public"."enum_events_regions" ADD VALUE 'Nepal';
  ALTER TYPE "public"."enum_events_regions" ADD VALUE 'United States';
  ALTER TYPE "public"."enum__events_v_version_names_language" ADD VALUE 'en';
  ALTER TYPE "public"."enum__events_v_version_regions" ADD VALUE 'Vietnam';
  ALTER TYPE "public"."enum__events_v_version_regions" ADD VALUE 'Laos';
  ALTER TYPE "public"."enum__events_v_version_regions" ADD VALUE 'Cambodia';
  ALTER TYPE "public"."enum__events_v_version_regions" ADD VALUE 'Bhutan';
  ALTER TYPE "public"."enum__events_v_version_regions" ADD VALUE 'Nepal';
  ALTER TYPE "public"."enum__events_v_version_regions" ADD VALUE 'United States';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "items_regions" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_items_regions";
  CREATE TYPE "public"."enum_items_regions" AS ENUM('China', 'Japan', 'Korea', 'Philippines', 'Thailand', 'Burma', 'Singapore');
  ALTER TABLE "items_regions" ALTER COLUMN "value" SET DATA TYPE "public"."enum_items_regions" USING "value"::"public"."enum_items_regions";
  ALTER TABLE "_items_v_version_regions" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum__items_v_version_regions";
  CREATE TYPE "public"."enum__items_v_version_regions" AS ENUM('China', 'Japan', 'Korea', 'Philippines', 'Thailand', 'Burma', 'Singapore');
  ALTER TABLE "_items_v_version_regions" ALTER COLUMN "value" SET DATA TYPE "public"."enum__items_v_version_regions" USING "value"::"public"."enum__items_v_version_regions";
  ALTER TABLE "events_names" ALTER COLUMN "language" SET DATA TYPE text;
  DROP TYPE "public"."enum_events_names_language";
  CREATE TYPE "public"."enum_events_names_language" AS ENUM('zh', 'ja', 'ko', 'th', 'my', 'fil');
  ALTER TABLE "events_names" ALTER COLUMN "language" SET DATA TYPE "public"."enum_events_names_language" USING "language"::"public"."enum_events_names_language";
  ALTER TABLE "events_regions" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_events_regions";
  CREATE TYPE "public"."enum_events_regions" AS ENUM('China', 'Japan', 'Korea', 'Philippines', 'Thailand', 'Burma', 'Singapore');
  ALTER TABLE "events_regions" ALTER COLUMN "value" SET DATA TYPE "public"."enum_events_regions" USING "value"::"public"."enum_events_regions";
  ALTER TABLE "_events_v_version_names" ALTER COLUMN "language" SET DATA TYPE text;
  DROP TYPE "public"."enum__events_v_version_names_language";
  CREATE TYPE "public"."enum__events_v_version_names_language" AS ENUM('zh', 'ja', 'ko', 'th', 'my', 'fil');
  ALTER TABLE "_events_v_version_names" ALTER COLUMN "language" SET DATA TYPE "public"."enum__events_v_version_names_language" USING "language"::"public"."enum__events_v_version_names_language";
  ALTER TABLE "_events_v_version_regions" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum__events_v_version_regions";
  CREATE TYPE "public"."enum__events_v_version_regions" AS ENUM('China', 'Japan', 'Korea', 'Philippines', 'Thailand', 'Burma', 'Singapore');
  ALTER TABLE "_events_v_version_regions" ALTER COLUMN "value" SET DATA TYPE "public"."enum__events_v_version_regions" USING "value"::"public"."enum__events_v_version_regions";`)
}
