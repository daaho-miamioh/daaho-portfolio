import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_merge_requests_kind" AS ENUM('merge', 'different');
  CREATE TYPE "public"."enum_merge_requests_status" AS ENUM('pending', 'approved', 'declined', 'undone');
  CREATE TABLE "merge_requests" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"summary" varchar,
  	"kind" "enum_merge_requests_kind" NOT NULL,
  	"keep_id" integer,
  	"evidence" varchar,
  	"status" "enum_merge_requests_status" DEFAULT 'pending' NOT NULL,
  	"proposed_by_id" integer,
  	"decided_by_id" integer,
  	"decided_at" timestamp(3) with time zone,
  	"decision_note" varchar,
  	"undone_by_id" integer,
  	"undone_at" timestamp(3) with time zone,
  	"proposal" jsonb,
  	"snapshot" jsonb,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "merge_requests_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"people_id" integer
  );
  
  ALTER TABLE "items" ADD COLUMN "review_awaiting_approval" boolean;
  ALTER TABLE "items" ADD COLUMN "review_approved_by_id" integer;
  ALTER TABLE "items" ADD COLUMN "review_approved_at" timestamp(3) with time zone;
  ALTER TABLE "_items_v" ADD COLUMN "version_review_awaiting_approval" boolean;
  ALTER TABLE "_items_v" ADD COLUMN "version_review_approved_by_id" integer;
  ALTER TABLE "_items_v" ADD COLUMN "version_review_approved_at" timestamp(3) with time zone;
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "merge_requests_id" integer;
  ALTER TABLE "merge_requests" ADD CONSTRAINT "merge_requests_keep_id_people_id_fk" FOREIGN KEY ("keep_id") REFERENCES "public"."people"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "merge_requests" ADD CONSTRAINT "merge_requests_proposed_by_id_users_id_fk" FOREIGN KEY ("proposed_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "merge_requests" ADD CONSTRAINT "merge_requests_decided_by_id_users_id_fk" FOREIGN KEY ("decided_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "merge_requests" ADD CONSTRAINT "merge_requests_undone_by_id_users_id_fk" FOREIGN KEY ("undone_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "merge_requests_rels" ADD CONSTRAINT "merge_requests_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."merge_requests"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "merge_requests_rels" ADD CONSTRAINT "merge_requests_rels_people_fk" FOREIGN KEY ("people_id") REFERENCES "public"."people"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "merge_requests_keep_idx" ON "merge_requests" USING btree ("keep_id");
  CREATE INDEX "merge_requests_status_idx" ON "merge_requests" USING btree ("status");
  CREATE INDEX "merge_requests_proposed_by_idx" ON "merge_requests" USING btree ("proposed_by_id");
  CREATE INDEX "merge_requests_decided_by_idx" ON "merge_requests" USING btree ("decided_by_id");
  CREATE INDEX "merge_requests_undone_by_idx" ON "merge_requests" USING btree ("undone_by_id");
  CREATE INDEX "merge_requests_updated_at_idx" ON "merge_requests" USING btree ("updated_at");
  CREATE INDEX "merge_requests_created_at_idx" ON "merge_requests" USING btree ("created_at");
  CREATE INDEX "merge_requests_rels_order_idx" ON "merge_requests_rels" USING btree ("order");
  CREATE INDEX "merge_requests_rels_parent_idx" ON "merge_requests_rels" USING btree ("parent_id");
  CREATE INDEX "merge_requests_rels_path_idx" ON "merge_requests_rels" USING btree ("path");
  CREATE INDEX "merge_requests_rels_people_id_idx" ON "merge_requests_rels" USING btree ("people_id");
  ALTER TABLE "items" ADD CONSTRAINT "items_review_approved_by_id_users_id_fk" FOREIGN KEY ("review_approved_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_items_v" ADD CONSTRAINT "_items_v_version_review_approved_by_id_users_id_fk" FOREIGN KEY ("version_review_approved_by_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_merge_requests_fk" FOREIGN KEY ("merge_requests_id") REFERENCES "public"."merge_requests"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "items_review_review_approved_by_idx" ON "items" USING btree ("review_approved_by_id");
  CREATE INDEX "_items_v_version_review_version_review_approved_by_idx" ON "_items_v" USING btree ("version_review_approved_by_id");
  CREATE INDEX "payload_locked_documents_rels_merge_requests_id_idx" ON "payload_locked_documents_rels" USING btree ("merge_requests_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "merge_requests" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "merge_requests_rels" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "merge_requests" CASCADE;
  DROP TABLE "merge_requests_rels" CASCADE;
  ALTER TABLE "items" DROP CONSTRAINT "items_review_approved_by_id_users_id_fk";
  
  ALTER TABLE "_items_v" DROP CONSTRAINT "_items_v_version_review_approved_by_id_users_id_fk";
  
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_merge_requests_fk";
  
  DROP INDEX "items_review_review_approved_by_idx";
  DROP INDEX "_items_v_version_review_version_review_approved_by_idx";
  DROP INDEX "payload_locked_documents_rels_merge_requests_id_idx";
  ALTER TABLE "items" DROP COLUMN "review_awaiting_approval";
  ALTER TABLE "items" DROP COLUMN "review_approved_by_id";
  ALTER TABLE "items" DROP COLUMN "review_approved_at";
  ALTER TABLE "_items_v" DROP COLUMN "version_review_awaiting_approval";
  ALTER TABLE "_items_v" DROP COLUMN "version_review_approved_by_id";
  ALTER TABLE "_items_v" DROP COLUMN "version_review_approved_at";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "merge_requests_id";
  DROP TYPE "public"."enum_merge_requests_kind";
  DROP TYPE "public"."enum_merge_requests_status";`)
}
