import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TABLE "transcript_checks" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"item_id" integer,
  	"source" varchar,
  	"made_at" timestamp(3) with time zone,
  	"count" numeric,
  	"marks" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "transcript_checks_id" integer;
  ALTER TABLE "transcript_checks" ADD CONSTRAINT "transcript_checks_item_id_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."items"("id") ON DELETE set null ON UPDATE no action;
  CREATE UNIQUE INDEX "transcript_checks_item_idx" ON "transcript_checks" USING btree ("item_id");
  CREATE INDEX "transcript_checks_updated_at_idx" ON "transcript_checks" USING btree ("updated_at");
  CREATE INDEX "transcript_checks_created_at_idx" ON "transcript_checks" USING btree ("created_at");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_transcript_checks_fk" FOREIGN KEY ("transcript_checks_id") REFERENCES "public"."transcript_checks"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_transcript_checks_id_idx" ON "payload_locked_documents_rels" USING btree ("transcript_checks_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "transcript_checks" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "transcript_checks" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_transcript_checks_fk";
  
  DROP INDEX "payload_locked_documents_rels_transcript_checks_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "transcript_checks_id";`)
}
